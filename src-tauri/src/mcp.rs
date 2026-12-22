use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanTask {
    pub id: String,
    pub owner: String,
    pub title: String,
    #[serde(default)]
    pub details: String,
    #[serde(default = "default_task_status")]
    pub status: String,
    #[serde(default)]
    pub summary: String,
}

fn default_task_status() -> String {
    "pending".to_string()
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PlanProposal {
    pub tab_id: String,
    pub director: String,
    pub goal: String,
    pub summary: String,
    pub tasks: Vec<PlanTask>,
    #[serde(default)]
    pub contracts: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BusMessage {
    pub id: u64,
    pub tab_id: String,
    pub ts: String,
    pub from: String,
    pub to: String,
    pub msg_type: String,
    pub task_id: Option<String>,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BusContract {
    pub tab_id: String,
    pub name: String,
    pub spec: String,
    pub author: String,
    pub ts: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FileLock {
    pub path: String,
    pub owner: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MastermindQuestion {
    pub id: String,
    pub tab_id: String,
    pub from: String,
    pub question: String,
    pub context: Option<String>,
    pub ts: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum McpBusEvent {
    PlanProposed {
        plan: PlanProposal,
    },
    Message {
        message: BusMessage,
    },
    Contract {
        contract: BusContract,
    },
    TaskUpdated {
        tab_id: String,
        task_id: String,
        status: String,
        summary: String,
        by: String,
    },
    LocksChanged {
        tab_id: String,
        locks: Vec<FileLock>,
    },
    MastermindQuestion {
        question: MastermindQuestion,
    },
}

#[derive(Default)]
struct TabBusState {
    next_msg_id: u64,
    messages: Vec<BusMessage>,
    contracts: Vec<BusContract>,
    tasks: Vec<PlanTask>,
    locks: HashMap<String, String>,
    plan: Option<PlanProposal>,
}

#[derive(Clone)]
pub struct McpBroker {
    port: u16,
    tabs: Arc<Mutex<HashMap<String, TabBusState>>>,
    app: Option<AppHandle>,
}

impl McpBroker {
    pub fn start(app: AppHandle) -> Result<Self, String> {
        Self::start_internal(Some(app))
    }

    fn start_internal(app: Option<AppHandle>) -> Result<Self, String> {
        let listener = TcpListener::bind("127.0.0.1:0")
            .map_err(|e| format!("No se pudo iniciar el Broker MCP local: {e}"))?;
        let port = listener
            .local_addr()
            .map_err(|e| format!("No se pudo leer el puerto MCP: {e}"))?
            .port();

        let broker = Self {
            port,
            tabs: Arc::new(Mutex::new(HashMap::new())),
            app,
        };

        let server_broker = broker.clone();
        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let b = server_broker.clone();
                thread::spawn(move || {
                    let _ = handle_http_connection(stream, &b);
                });
            }
        });

        Ok(broker)
    }

    fn emit_event(&self, event: McpBusEvent) {
        if let Some(ref app) = self.app {
            let _ = app.emit("mcp:event", event);
        }
    }

    pub fn url_for(&self, tab_id: &str, agent: &str) -> String {
        format!(
            "http://127.0.0.1:{}/mcp?tab={}&agent={}",
            self.port,
            percent_encode_simple(tab_id),
            percent_encode_simple(agent)
        )
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn register_agy_mcp(&self, tab_id: &str) {
        let Some(path) = agy_mcp_config_path() else {
            return;
        };
        let url = self.url_for(tab_id, "agy");
        let mut root = std::fs::read_to_string(&path)
            .ok()
            .and_then(|raw| serde_json::from_str::<Value>(&raw).ok())
            .filter(|v| v.is_object())
            .unwrap_or_else(|| json!({ "mcpServers": {} }));

        if !root.get("mcpServers").map(|v| v.is_object()).unwrap_or(false) {
            root["mcpServers"] = json!({});
        }
        if let Some(servers) = root.get_mut("mcpServers").and_then(|v| v.as_object_mut()) {
            servers.insert(
                "relay_bus".to_string(),
                json!({
                    "disabled": false,
                    "url": url,
                    "serverUrl": url
                }),
            );
        }

        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(pretty) = serde_json::to_string_pretty(&root) {
            let _ = std::fs::write(&path, format!("{pretty}\n"));
        }
    }

    pub fn unregister_agy_mcp() {
        let Some(path) = agy_mcp_config_path() else {
            return;
        };
        let Ok(raw) = std::fs::read_to_string(&path) else {
            return;
        };
        let Ok(mut root) = serde_json::from_str::<Value>(&raw) else {
            return;
        };
        let removed = root
            .get_mut("mcpServers")
            .and_then(|v| v.as_object_mut())
            .map(|servers| servers.remove("relay_bus").is_some())
            .unwrap_or(false);
        if removed {
            if let Ok(pretty) = serde_json::to_string_pretty(&root) {
                let _ = std::fs::write(&path, format!("{pretty}\n"));
            }
        }
    }

    pub fn reset_tab(&self, tab_id: &str) {
        if let Ok(mut guard) = self.tabs.lock() {
            guard.remove(tab_id);
        }
    }

    pub fn seed_approved_plan(&self, plan: PlanProposal) {
        if let Ok(mut guard) = self.tabs.lock() {
            let tab = guard.entry(plan.tab_id.clone()).or_default();
            tab.tasks = plan.tasks.clone();
            tab.plan = Some(plan);
        }
    }

    pub fn post_mastermind_message(&self, tab_id: &str, to: &str, msg_type: &str, body: &str) -> BusMessage {
        let msg = {
            let mut guard = self.tabs.lock().unwrap();
            let tab = guard.entry(tab_id.to_string()).or_default();
            tab.next_msg_id += 1;
            let m = BusMessage {
                id: tab.next_msg_id,
                tab_id: tab_id.to_string(),
                ts: iso_now_short(),
                from: "mastermind".to_string(),
                to: to.to_string(),
                msg_type: msg_type.to_string(),
                task_id: None,
                body: body.to_string(),
            };
            tab.messages.push(m.clone());
            m
        };
        self.emit_event(McpBusEvent::Message { message: msg.clone() });
        msg
    }

    pub fn handle_jsonrpc(&self, tab_id: &str, agent: &str, req: &Value) -> Option<Value> {
        let id = req.get("id").cloned();
        let method = req.get("method").and_then(|v| v.as_str()).unwrap_or("");
        let params = req.get("params").cloned().unwrap_or_else(|| json!({}));

        // JSON-RPC notifications (no id) require no response payload
        if id.is_none() || method.starts_with("notifications/") {
            return None;
        }
        let req_id = id.unwrap();

        match method {
            "initialize" => {
                let client_proto = params
                    .get("protocolVersion")
                    .and_then(|v| v.as_str())
                    .unwrap_or("2025-03-26");
                Some(json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "protocolVersion": client_proto,
                        "capabilities": {
                            "tools": { "listChanged": false }
                        },
                        "serverInfo": {
                            "name": "relay_bus",
                            "version": "0.2.0"
                        }
                    }
                }))
            }
            "ping" => Some(json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {}
            })),
            "tools/list" => Some(json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "result": {
                    "tools": tool_definitions()
                }
            })),
            "tools/call" => {
                let name = params.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let args = params
                    .get("arguments")
                    .cloned()
                    .unwrap_or_else(|| json!({}));
                let (is_error, text) = self.execute_tool(tab_id, agent, name, &args);
                Some(json!({
                    "jsonrpc": "2.0",
                    "id": req_id,
                    "result": {
                        "content": [{ "type": "text", "text": text }],
                        "isError": is_error
                    }
                }))
            }
            _ => Some(json!({
                "jsonrpc": "2.0",
                "id": req_id,
                "error": {
                    "code": -32601,
                    "message": format!("Método MCP no soportado: {method}")
                }
            })),
        }
    }

    fn execute_tool(&self, tab_id: &str, agent: &str, name: &str, args: &Value) -> (bool, String) {
        match name {
            "propose_plan" => {
                let goal = args
                    .get("goal")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let summary = args
                    .get("summary")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let contracts = args
                    .get("contracts")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|v| v.as_str().map(|s| s.to_string()))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let tasks: Vec<PlanTask> = args
                    .get("tasks")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .enumerate()
                            .map(|(i, t)| PlanTask {
                                id: t
                                    .get("id")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or(&format!("T{}", i + 1))
                                    .to_string(),
                                owner: t
                                    .get("owner")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or(agent)
                                    .to_string(),
                                title: t
                                    .get("title")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("Subtarea")
                                    .to_string(),
                                details: t
                                    .get("details")
                                    .and_then(|v| v.as_str())
                                    .unwrap_or("")
                                    .to_string(),
                                status: "pending".to_string(),
                                summary: String::new(),
                            })
                            .collect()
                    })
                    .unwrap_or_default();

                if tasks.is_empty() {
                    return (
                        true,
                        "propose_plan requiere al menos una subtarea en `tasks`.".to_string(),
                    );
                }

                let plan = PlanProposal {
                    tab_id: tab_id.to_string(),
                    director: agent.to_string(),
                    goal,
                    summary,
                    tasks,
                    contracts,
                };

                if let Ok(mut guard) = self.tabs.lock() {
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    tab.tasks = plan.tasks.clone();
                    tab.plan = Some(plan.clone());
                }
                self.emit_event(McpBusEvent::PlanProposed { plan });
                (
                    false,
                    "Plan enviado a la Mente Maestra para aprobación. No modifiques archivos todavía hasta recibir aprobación.".to_string(),
                )
            }

            "send_message" => {
                let to = args
                    .get("to")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_lowercase();
                let msg_type = args
                    .get("msg_type")
                    .and_then(|v| v.as_str())
                    .unwrap_or("TASK_ASSIGN")
                    .trim()
                    .to_uppercase();
                let body = args
                    .get("body")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let task_id = args
                    .get("task_id")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());

                if to.is_empty() || body.is_empty() {
                    return (true, "send_message requiere `to` y `body` no vacíos.".to_string());
                }

                let msg = {
                    let mut guard = self.tabs.lock().unwrap();
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    tab.next_msg_id += 1;
                    let m = BusMessage {
                        id: tab.next_msg_id,
                        tab_id: tab_id.to_string(),
                        ts: iso_now_short(),
                        from: agent.to_string(),
                        to: to.clone(),
                        msg_type,
                        task_id,
                        body,
                    };
                    tab.messages.push(m.clone());
                    m
                };

                self.emit_event(McpBusEvent::Message { message: msg.clone() });

                (
                    false,
                    format!(
                        "Mensaje #{} entregado al bus para `{}`.",
                        msg.id, msg.to
                    ),
                )
            }

            "read_messages" => {
                let since_id = args.get("since_id").and_then(|v| v.as_u64()).unwrap_or(0);
                let payload = {
                    let guard = self.tabs.lock().unwrap();
                    if let Some(tab) = guard.get(tab_id) {
                        let msgs: Vec<&BusMessage> = tab
                            .messages
                            .iter()
                            .filter(|m| m.id > since_id)
                            .collect();
                        json!({
                            "messages": msgs,
                            "contracts": tab.contracts,
                            "tasks": tab.tasks,
                            "locks": tab.locks
                        })
                    } else {
                        json!({ "messages": [], "contracts": [], "tasks": [], "locks": {} })
                    }
                };
                (
                    false,
                    serde_json::to_string_pretty(&payload).unwrap_or_else(|_| "{}".to_string()),
                )
            }

            "publish_contract" => {
                let cname = args
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let spec = args
                    .get("spec")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();

                if cname.is_empty() || spec.is_empty() {
                    return (
                        true,
                        "publish_contract requiere `name` y `spec`.".to_string(),
                    );
                }

                let peer = if agent == "agy" { "codex" } else { "agy" };
                let (contract, msg) = {
                    let mut guard = self.tabs.lock().unwrap();
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    let ts = iso_now_short();
                    let c = BusContract {
                        tab_id: tab_id.to_string(),
                        name: cname.clone(),
                        spec: spec.clone(),
                        author: agent.to_string(),
                        ts: ts.clone(),
                    };
                    if let Some(existing) = tab.contracts.iter_mut().find(|x| x.name == cname) {
                        *existing = c.clone();
                    } else {
                        tab.contracts.push(c.clone());
                    }
                    tab.next_msg_id += 1;
                    let m = BusMessage {
                        id: tab.next_msg_id,
                        tab_id: tab_id.to_string(),
                        ts,
                        from: agent.to_string(),
                        to: peer.to_string(),
                        msg_type: "CONTRACT".to_string(),
                        task_id: None,
                        body: format!("[{cname}]\n{spec}"),
                    };
                    tab.messages.push(m.clone());
                    (c, m)
                };

                self.emit_event(McpBusEvent::Contract { contract });
                self.emit_event(McpBusEvent::Message { message: msg });

                (false, format!("Contrato `{cname}` publicado y notificado a `{peer}`."))
            }

            "claim_files" => {
                let paths = extract_string_array(args.get("paths"));
                if paths.is_empty() {
                    return (true, "claim_files requiere una lista `paths`.".to_string());
                }

                let (conflicts, locks_vec) = {
                    let mut guard = self.tabs.lock().unwrap();
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    let mut conflicts = Vec::new();
                    for p in &paths {
                        if let Some(holder) = tab.locks.get(p) {
                            if holder != agent {
                                conflicts.push(format!("{p} (bloqueado por {holder})"));
                            }
                        }
                    }
                    if conflicts.is_empty() {
                        for p in &paths {
                            tab.locks.insert(p.clone(), agent.to_string());
                        }
                    }
                    let locks_vec: Vec<FileLock> = tab
                        .locks
                        .iter()
                        .map(|(path, owner)| FileLock {
                            path: path.clone(),
                            owner: owner.clone(),
                        })
                        .collect();
                    (conflicts, locks_vec)
                };

                if !conflicts.is_empty() {
                    return (
                        true,
                        format!(
                            "Conflicto de candado cooperativo: {}. Coordina por send_message antes de editar.",
                            conflicts.join(", ")
                        ),
                    );
                }

                self.emit_event(McpBusEvent::LocksChanged {
                    tab_id: tab_id.to_string(),
                    locks: locks_vec,
                });
                (false, format!("Candado adquirido sobre: {}", paths.join(", ")))
            }

            "release_files" => {
                let paths = extract_string_array(args.get("paths"));
                let locks_vec = {
                    let mut guard = self.tabs.lock().unwrap();
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    if paths.is_empty() {
                        tab.locks.retain(|_, owner| owner != agent);
                    } else {
                        for p in &paths {
                            if tab.locks.get(p).map(|o| o == agent).unwrap_or(false) {
                                tab.locks.remove(p);
                            }
                        }
                    }
                    tab.locks
                        .iter()
                        .map(|(path, owner)| FileLock {
                            path: path.clone(),
                            owner: owner.clone(),
                        })
                        .collect::<Vec<_>>()
                };

                self.emit_event(McpBusEvent::LocksChanged {
                    tab_id: tab_id.to_string(),
                    locks: locks_vec,
                });
                (false, "Candados liberados.".to_string())
            }

            "update_task" => {
                let task_id = args
                    .get("task_id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let status = args
                    .get("status")
                    .and_then(|v| v.as_str())
                    .unwrap_or("in_progress")
                    .trim()
                    .to_lowercase();
                let summary = args
                    .get("summary")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();

                if task_id.is_empty() {
                    return (true, "update_task requiere `task_id`.".to_string());
                }

                if let Ok(mut guard) = self.tabs.lock() {
                    let tab = guard.entry(tab_id.to_string()).or_default();
                    if let Some(t) = tab.tasks.iter_mut().find(|t| t.id == task_id) {
                        t.status = status.clone();
                        t.summary = summary.clone();
                    } else {
                        tab.tasks.push(PlanTask {
                            id: task_id.clone(),
                            owner: agent.to_string(),
                            title: task_id.clone(),
                            details: String::new(),
                            status: status.clone(),
                            summary: summary.clone(),
                        });
                    }
                }

                self.emit_event(McpBusEvent::TaskUpdated {
                    tab_id: tab_id.to_string(),
                    task_id: task_id.clone(),
                    status: status.clone(),
                    summary,
                    by: agent.to_string(),
                });
                (false, format!("Subtarea {task_id} actualizada a `{status}`."))
            }

            "ask_mastermind" => {
                let question = args
                    .get("question")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .trim()
                    .to_string();
                let context = args
                    .get("context")
                    .and_then(|v| v.as_str())
                    .map(|s| s.trim().to_string())
                    .filter(|s| !s.is_empty());

                if question.is_empty() {
                    return (true, "ask_mastermind requiere `question`.".to_string());
                }

                let q = MastermindQuestion {
                    id: Uuid::new_v4().to_string(),
                    tab_id: tab_id.to_string(),
                    from: agent.to_string(),
                    question,
                    context,
                    ts: iso_now_short(),
                };
                self.emit_event(McpBusEvent::MastermindQuestion { question: q });
                (
                    false,
                    "Pregunta escalada a la Mente Maestra en el Chat. Espera su respuesta antes de continuar con esa decisión.".to_string(),
                )
            }

            _ => (true, format!("Herramienta desconocida en relay_bus: {name}")),
        }
    }
}

fn tool_definitions() -> Value {
    let safe_write = json!({
        "readOnlyHint": false,
        "destructiveHint": false,
        "idempotentHint": false,
        "openWorldHint": false
    });
    let safe_read = json!({
        "readOnlyHint": true,
        "destructiveHint": false,
        "idempotentHint": true,
        "openWorldHint": false
    });

    json!([
        {
            "name": "propose_plan",
            "description": "Publica el plan inicial estructurado del Director para aprobación de la Mente Maestra antes de modificar archivos.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "goal": { "type": "string", "description": "Objetivo general de la tarea" },
                    "summary": { "type": "string", "description": "Resumen corto de la estrategia de reparto" },
                    "tasks": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "id": { "type": "string", "description": "Identificador corto, ej. T1" },
                                "owner": { "type": "string", "enum": ["agy", "codex"] },
                                "title": { "type": "string" },
                                "details": { "type": "string" }
                            },
                            "required": ["id", "owner", "title"]
                        }
                    },
                    "contracts": {
                        "type": "array",
                        "items": { "type": "string" },
                        "description": "Lista breve de contratos a compartir (API, tipos, puertos)"
                    }
                },
                "required": ["goal", "summary", "tasks"]
            }
        },
        {
            "name": "send_message",
            "description": "Envía un mensaje tipado al otro agente (agy o codex) o a mastermind por el bus MCP.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "to": { "type": "string", "enum": ["agy", "codex", "mastermind"] },
                    "msg_type": { "type": "string", "enum": ["TASK_ASSIGN", "CONTRACT", "QUESTION", "REVIEW_REQUEST", "DONE", "BLOCKED"] },
                    "body": { "type": "string" },
                    "task_id": { "type": "string" }
                },
                "required": ["to", "msg_type", "body"]
            }
        },
        {
            "name": "read_messages",
            "description": "Lee los mensajes pendientes, contratos publicados, tareas y candados activos de la sesión.",
            "annotations": safe_read,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "since_id": { "type": "integer", "description": "ID del último mensaje leído (0 para todos)" }
                }
            }
        },
        {
            "name": "publish_contract",
            "description": "Publica un contrato técnico compartido (API, esquema JSON, tipos, rutas) y notifica automáticamente al otro agente.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "name": { "type": "string" },
                    "spec": { "type": "string" }
                },
                "required": ["name", "spec"]
            }
        },
        {
            "name": "claim_files",
            "description": "Adquiere candado cooperativo sobre uno o más archivos antes de editarlos.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } }
                },
                "required": ["paths"]
            }
        },
        {
            "name": "release_files",
            "description": "Libera candados cooperativos de archivos al finalizar la edición.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "paths": { "type": "array", "items": { "type": "string" } }
                }
            }
        },
        {
            "name": "update_task",
            "description": "Actualiza el estado de una subtarea en el tablero compartido.",
            "annotations": safe_write,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "task_id": { "type": "string" },
                    "status": { "type": "string", "enum": ["pending", "in_progress", "needs_review", "blocked", "done"] },
                    "summary": { "type": "string" }
                },
                "required": ["task_id", "status"]
            }
        },
        {
            "name": "ask_mastermind",
            "description": "Escala una pregunta o bloqueo real al Chat del usuario (Mente Maestra).",
            "annotations": safe_read,
            "inputSchema": {
                "type": "object",
                "properties": {
                    "question": { "type": "string" },
                    "context": { "type": "string" }
                },
                "required": ["question"]
            }
        }
    ])
}

fn extract_string_array(val: Option<&Value>) -> Vec<String> {
    val.and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.trim().to_string()))
                .filter(|s| !s.is_empty())
                .collect()
        })
        .unwrap_or_default()
}

fn handle_http_connection(mut stream: TcpStream, broker: &McpBroker) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("/");

    let mut content_length: usize = 0;
    let mut is_chunked = false;
    let mut session_id = String::new();

    loop {
        let mut line = String::new();
        if reader.read_line(&mut line)? == 0 {
            break;
        }
        let trimmed = line.trim();
        if trimmed.is_empty() {
            break;
        }
        if let Some((k, v)) = trimmed.split_once(':') {
            let kl = k.trim().to_lowercase();
            let val = v.trim();
            if kl == "content-length" {
                content_length = val.parse().unwrap_or(0);
            } else if kl == "transfer-encoding" && val.to_lowercase().contains("chunked") {
                is_chunked = true;
            } else if kl == "mcp-session-id" {
                session_id = val.to_string();
            }
        }
    }

    let (tab_id, agent) = parse_query_params(target);
    let resp_session = if session_id.is_empty() {
        format!("relay-{tab_id}-{agent}")
    } else {
        session_id
    };

    if method == "GET" {
        return write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            &resp_session,
            "Use POST for MCP Streamable HTTP requests",
        );
    }

    if method == "DELETE" {
        return write_http_response(&mut stream, "200 OK", "application/json", &resp_session, "{}");
    }

    if method != "POST" {
        return write_http_response(
            &mut stream,
            "405 Method Not Allowed",
            "text/plain",
            &resp_session,
            "Method Not Allowed",
        );
    }

    let body_bytes = if is_chunked {
        read_chunked_body(&mut reader)?
    } else {
        let mut buf = vec![0u8; content_length];
        reader.read_exact(&mut buf)?;
        buf
    };

    let Ok(json_val) = serde_json::from_slice::<Value>(&body_bytes) else {
        return write_http_response(
            &mut stream,
            "400 Bad Request",
            "application/json",
            &resp_session,
            r#"{"jsonrpc":"2.0","error":{"code":-32700,"message":"Invalid JSON"}}"#,
        );
    };

    if let Some(arr) = json_val.as_array() {
        let mut responses = Vec::new();
        for item in arr {
            if let Some(resp) = broker.handle_jsonrpc(&tab_id, &agent, item) {
                responses.push(resp);
            }
        }
        if responses.is_empty() {
            return write_http_response(&mut stream, "202 Accepted", "application/json", &resp_session, "");
        }
        let body = serde_json::to_string(&responses).unwrap_or_else(|_| "[]".to_string());
        return write_http_response(&mut stream, "200 OK", "application/json", &resp_session, &body);
    }

    match broker.handle_jsonrpc(&tab_id, &agent, &json_val) {
        Some(resp) => {
            let body = serde_json::to_string(&resp).unwrap_or_else(|_| "{}".to_string());
            write_http_response(&mut stream, "200 OK", "application/json", &resp_session, &body)
        }
        None => write_http_response(&mut stream, "202 Accepted", "application/json", &resp_session, ""),
    }
}

fn read_chunked_body<R: BufRead>(reader: &mut R) -> std::io::Result<Vec<u8>> {
    let mut out = Vec::new();
    loop {
        let mut size_line = String::new();
        reader.read_line(&mut size_line)?;
        let hex_str = size_line.trim().split(';').next().unwrap_or("0");
        let size = usize::from_str_radix(hex_str, 16).unwrap_or(0);
        if size == 0 {
            let mut trail = String::new();
            let _ = reader.read_line(&mut trail);
            break;
        }
        let mut chunk = vec![0u8; size];
        reader.read_exact(&mut chunk)?;
        out.extend_from_slice(&chunk);
        let mut crlf = [0u8; 2];
        let _ = reader.read_exact(&mut crlf);
    }
    Ok(out)
}

fn write_http_response(
    stream: &mut TcpStream,
    status: &str,
    content_type: &str,
    session_id: &str,
    body: &str,
) -> std::io::Result<()> {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nMcp-Session-Id: {session_id}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        body.len()
    );
    stream.write_all(header.as_bytes())?;
    if !body.is_empty() {
        stream.write_all(body.as_bytes())?;
    }
    stream.flush()
}

fn agy_mcp_config_path() -> Option<std::path::PathBuf> {
    dirs::home_dir().map(|h| h.join(".gemini/config/mcp_config.json"))
}

fn parse_query_params(target: &str) -> (String, String) {
    let mut tab = "default".to_string();
    let mut agent = "agy".to_string();
    if let Some((_, query)) = target.split_once('?') {
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == "tab" && !v.is_empty() {
                    tab = v.to_string();
                } else if k == "agent" && !v.is_empty() {
                    agent = v.to_string();
                }
            }
        }
    }
    (tab, agent)
}

fn percent_encode_simple(raw: &str) -> String {
    raw.chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') {
                c.to_string()
            } else {
                format!("%{:02X}", c as u32)
            }
        })
        .collect()
}

fn iso_now_short() -> String {
    // Lightweight wall-clock HH:MM:SS without adding chrono dependency
    use std::time::{SystemTime, UNIX_EPOCH};
    let secs = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let day_secs = secs % 86400;
    let h = day_secs / 3600;
    let m = (day_secs % 3600) / 60;
    let s = day_secs % 60;
    format!("{h:02}:{m:02}:{s:02}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_query_params_cleanly() {
        let (tab, agent) = parse_query_params("/mcp?tab=tab-123&agent=codex");
        assert_eq!(tab, "tab-123");
        assert_eq!(agent, "codex");
    }

    #[test]
    fn tool_definitions_expose_all_8_tools() {
        let tools = tool_definitions();
        let arr = tools.as_array().unwrap();
        assert_eq!(arr.len(), 8);
    }

    fn http_post_mcp(port: u16, tab: &str, agent: &str, payload: &Value) -> (String, Value) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).expect("connect mcp");
        let body = serde_json::to_string(payload).unwrap();
        let req = format!(
            "POST /mcp?tab={tab}&agent={agent} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/json\r\nAccept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        );
        stream.write_all(req.as_bytes()).unwrap();
        stream.flush().unwrap();

        let mut raw = String::new();
        stream.read_to_string(&mut raw).unwrap();
        let (head, resp_body) = raw.split_once("\r\n\r\n").expect("valid http response");
        let status = head.lines().next().unwrap_or("").to_string();
        let json_val: Value = serde_json::from_str(resp_body).unwrap_or(json!({}));
        (status, json_val)
    }

    #[test]
    fn end_to_end_streamable_http_mcp_workflow() {
        let broker = McpBroker::start_internal(None).expect("start test broker");
        let port = broker.port();

        // 1. initialize
        let (status, init) = http_post_mcp(
            port,
            "tab-test",
            "agy",
            &json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-03-26" }
            }),
        );
        assert!(status.contains("200 OK"));
        assert_eq!(init["result"]["serverInfo"]["name"], "relay_bus");

        // 2. tools/list
        let (_, list) = http_post_mcp(
            port,
            "tab-test",
            "agy",
            &json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }),
        );
        assert_eq!(list["result"]["tools"].as_array().unwrap().len(), 8);

        // 3. agy proposes plan
        let (_, plan_res) = http_post_mcp(
            port,
            "tab-test",
            "agy",
            &json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": {
                    "name": "propose_plan",
                    "arguments": {
                        "goal": "Construir API y frontend",
                        "summary": "Reparto limpio en paralelo",
                        "tasks": [
                            { "id": "T1", "owner": "agy", "title": "Frontend", "details": "UI Svelte" },
                            { "id": "T2", "owner": "codex", "title": "Backend", "details": "Endpoints" }
                        ],
                        "contracts": ["GET /api/health"]
                    }
                }
            }),
        );
        assert_eq!(plan_res["result"]["isError"], false);

        // 4. codex publishes contract
        let (_, contract_res) = http_post_mcp(
            port,
            "tab-test",
            "codex",
            &json!({
                "jsonrpc": "2.0",
                "id": 4,
                "method": "tools/call",
                "params": {
                    "name": "publish_contract",
                    "arguments": {
                        "name": "health_api",
                        "spec": "GET /api/health -> { ok: true }"
                    }
                }
            }),
        );
        assert_eq!(contract_res["result"]["isError"], false);

        // 5. agy claims file, codex hits cooperative lock conflict
        let (_, claim_agy) = http_post_mcp(
            port,
            "tab-test",
            "agy",
            &json!({
                "jsonrpc": "2.0",
                "id": 5,
                "method": "tools/call",
                "params": {
                    "name": "claim_files",
                    "arguments": { "paths": ["src/shared.ts"] }
                }
            }),
        );
        assert_eq!(claim_agy["result"]["isError"], false);

        let (_, claim_codex) = http_post_mcp(
            port,
            "tab-test",
            "codex",
            &json!({
                "jsonrpc": "2.0",
                "id": 6,
                "method": "tools/call",
                "params": {
                    "name": "claim_files",
                    "arguments": { "paths": ["src/shared.ts"] }
                }
            }),
        );
        assert_eq!(claim_codex["result"]["isError"], true);

        // 6. codex sends message and agy reads bus state
        let (_, send_res) = http_post_mcp(
            port,
            "tab-test",
            "codex",
            &json!({
                "jsonrpc": "2.0",
                "id": 7,
                "method": "tools/call",
                "params": {
                    "name": "send_message",
                    "arguments": {
                        "to": "agy",
                        "msg_type": "DONE",
                        "task_id": "T2",
                        "body": "Backend listo y probado"
                    }
                }
            }),
        );
        assert_eq!(send_res["result"]["isError"], false);

        let (_, read_res) = http_post_mcp(
            port,
            "tab-test",
            "agy",
            &json!({
                "jsonrpc": "2.0",
                "id": 8,
                "method": "tools/call",
                "params": {
                    "name": "read_messages",
                    "arguments": { "since_id": 0 }
                }
            }),
        );
        let text = read_res["result"]["content"][0]["text"].as_str().unwrap();
        let bus: Value = serde_json::from_str(text).unwrap();
        assert_eq!(bus["contracts"].as_array().unwrap().len(), 1);
        assert_eq!(bus["tasks"].as_array().unwrap().len(), 2);
        assert!(bus["messages"].as_array().unwrap().len() >= 2);
    }
}
