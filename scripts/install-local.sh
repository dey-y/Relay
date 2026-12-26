#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BIN_STORE="$HOME/.local/share/relay/bin"
WRAPPER_BIN="$HOME/.local/bin/relay"
APPS_DIR="$HOME/.local/share/applications"
ICON_512_DIR="$HOME/.local/share/icons/hicolor/512x512/apps"
ICON_256_DIR="$HOME/.local/share/icons/hicolor/256x256/apps"
ICON_128_DIR="$HOME/.local/share/icons/hicolor/128x128/apps"
ICON_32_DIR="$HOME/.local/share/icons/hicolor/32x32/apps"

echo "[1/4] Compilando Relay en modo release (Tauri v2 + Svelte 5)..."
cd "$REPO_DIR"
nix develop -c cargo tauri build --no-bundle

echo "[2/4] Instalando binario release en $BIN_STORE/relay..."
mkdir -p "$BIN_STORE" "$HOME/.local/bin" "$APPS_DIR" \
  "$ICON_512_DIR" "$ICON_256_DIR" "$ICON_128_DIR" "$ICON_32_DIR"
cp -f "$REPO_DIR/src-tauri/target/release/relay" "$BIN_STORE/relay.new"
chmod +x "$BIN_STORE/relay.new"
mv -f "$BIN_STORE/relay.new" "$BIN_STORE/relay"

echo "[3/4] Generando lanzador nativo con entorno Nix en $WRAPPER_BIN..."
# Registrar GC root del entorno runtime para que nix-collect-garbage no elimine
# glib-networking ni los esquemas GTK/GSettings mientras Relay esté instalado.
nix develop --profile "$HOME/.local/share/relay/runtime-env-profile" "$REPO_DIR" -c true >/dev/null 2>&1 || true

GIO_MODS="$(nix develop -c bash -c 'printf %s "${GIO_EXTRA_MODULES:-}"')"
RAW_NIX_XDG="$(nix develop -c bash -c 'printf %s "${XDG_DATA_DIRS:-}"')"

# Filtrar y deduplicar XDG_DATA_DIRS para evitar escanear ~80 rutas -dev al arrancar.
declare -A seen_xdg=()
filtered_xdg=()
IFS=':' read -r -a xdg_parts <<< "$RAW_NIX_XDG"
for dir in "${xdg_parts[@]}"; do
  [[ -n "$dir" && -z "${seen_xdg[$dir]:-}" ]] || continue
  case "$dir" in
    *gsettings-schemas*|*gtk+3-*/share|*gtk4-*/share|*hicolor-icon-theme*|*adwaita-icon-theme*)
      seen_xdg["$dir"]=1
      filtered_xdg+=("$dir")
      ;;
  esac
done
NIX_XDG=""
if [[ ${#filtered_xdg[@]} -gt 0 ]]; then
  NIX_XDG="$(IFS=:; echo "${filtered_xdg[*]}")"
fi

cat > "$WRAPPER_BIN" <<EOF
#!/usr/bin/env bash
set -euo pipefail
export GIO_EXTRA_MODULES="${GIO_MODS}"
if [[ -n "${NIX_XDG}" ]]; then
  export XDG_DATA_DIRS="${NIX_XDG}:\${XDG_DATA_DIRS:-/run/current-system/sw/share}"
fi
export PATH="\$HOME/.gemini/antigravity/bin:\$HOME/.config/Antigravity/bin:\$HOME/.local/bin:\$HOME/.nix-profile/bin:/etc/profiles/per-user/\$USER/bin:/run/current-system/sw/bin:\$PATH"
exec "$BIN_STORE/relay" "\$@"
EOF
chmod +x "$WRAPPER_BIN"

echo "[4/4] Instalando iconos y entrada de escritorio (Win+R / Caelestia)..."
rm -f "$HOME/.local/share/icons/hicolor/scalable/apps/relay.svg"
cp -f "$REPO_DIR/src-tauri/icons/icon.png" "$ICON_512_DIR/relay.png"
cp -f "$REPO_DIR/src-tauri/icons/128x128@2x.png" "$ICON_256_DIR/relay.png"
cp -f "$REPO_DIR/src-tauri/icons/128x128.png" "$ICON_128_DIR/relay.png"
cp -f "$REPO_DIR/src-tauri/icons/32x32.png" "$ICON_32_DIR/relay.png"

cat > "$APPS_DIR/relay.desktop" <<EOF
[Desktop Entry]
Type=Application
Version=1.0
Name=Relay
GenericName=Orquestador Dual IA
Comment=Interfaz nativa para colaborar con agy, codex y terminales fish
Exec=$WRAPPER_BIN
Icon=relay
Terminal=false
Categories=Development;Utility;
Keywords=ai;ia;agy;codex;antigravity;dual;terminal;mcp;relay;
StartupNotify=true
StartupWMClass=relay
EOF

command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database "$APPS_DIR" || true
command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -f -t "$HOME/.local/share/icons/hicolor" || true

echo "Listo: ya puedes abrir Relay desde Win+R (Caelestia) o ejecutando 'relay' en terminal."
