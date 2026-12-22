---
name: relay-agent-orchestration
description: >-
  Protocolo de colaboración Dual en vivo entre agy y codex usando el Broker MCP
  local relay_bus de Relay (plan obligatorio, contratos, candados y relevo).
---

# Relay Agent Orchestration (`relay_bus` MCP)

Aplica esta skill cuando participes en una sesión **Modo Equipo (Dual)** de Relay junto al otro agente (`agy` ↔ `codex`) sobre el mismo workspace.

## 1. Roles
- **Mente Maestra (Usuario):** define el objetivo, aprueba el plan inicial y responde solo si se escala una duda real (`ask_mastermind`).
- **Director (`★`):** analiza el proyecto primero en solo lectura, propone el plan estructurado llamando a `propose_plan`, reparte subtareas tras la aprobación y entrega el resumen final al usuario.
- **Colaborador:** ejecuta sus subtareas asignadas, respeta contratos y candados, y notifica resultados o bloqueos al Director.

## 2. Herramientas del Broker MCP (`relay_bus`)
- `propose_plan(goal, summary, tasks, contracts)`: (solo fase de planificación) publica el plan estructurado para aprobación del usuario antes de tocar archivos.
- `publish_contract(name, spec)`: publica contratos compartidos (esquemas API, tipos, rutas, puertos) para trabajar en paralelo desde el minuto 1.
- `send_message(to, msg_type, body, task_id)`: envía mensajes tipados (`TASK_ASSIGN`, `CONTRACT`, `QUESTION`, `REVIEW_REQUEST`, `DONE`, `BLOCKED`). **Prohibidos mensajes vacíos o de cortesía.**
- `read_messages(since_id)`: lee mensajes pendientes del bus al despertar o entre hitos.
- `claim_files(paths)` / `release_files(paths)`: bloqueo cooperativo obligatorio antes de editar ficheros compartidos; liberar al terminar.
- `update_task(task_id, status, summary)`: actualiza el estado (`pending`, `in_progress`, `needs_review`, `blocked`, `done`).
- `ask_mastermind(question, context)`: escala al usuario únicamente ante ambigüedades reales o tras 2 fallos seguidos.

## 3. Reglas anti-bucle y disciplina
1. Nunca modificar archivos antes de recibir la aprobación del plan.
2. Responder siempre con acciones concretas; cuando tu subtarea esté verificada, llama a `update_task(..., "done", ...)` y `send_message(to=<director>, msg_type="DONE", ...)`.
3. No repetir mensajes idénticos ni crear archivos de bitácora dentro del repo; Relay registra la sesión automáticamente en `~/.local/share/relay/sessions/`.
