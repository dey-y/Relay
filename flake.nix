{
  description = "Relay — Orquestador de escritorio Tauri v2 (Rust + Svelte 5) para agy y codex";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-26.05";
  };

  outputs = { self, nixpkgs }:
    let
      system = "x86_64-linux";
      pkgs = import nixpkgs { inherit system; };
    in
    {
      devShells.${system}.default = pkgs.mkShell {
        name = "relay-dev";

        nativeBuildInputs = with pkgs; [
          rustc
          cargo
          rustfmt
          clippy
          rust-analyzer
          cargo-tauri
          nodejs_22
          pnpm
          pkg-config
          wrapGAppsHook4
        ];

        buildInputs = with pkgs; [
          at-spi2-atk
          atkmm
          cairo
          gdk-pixbuf
          glib
          gtk3
          harfbuzz
          librsvg
          libsoup_3
          pango
          webkitgtk_4_1
          openssl
          dbus
          glib-networking
        ];

        shellHook = ''
          # Nota: No forzar WEBKIT_DISABLE_DMABUF_RENDERER=1 en WebKitGTK 2.54+
          # porque rompe el repintado/damage-tracking en ventanas transparentes bajo Wayland/Hyprland.
          export GIO_EXTRA_MODULES="${pkgs.glib-networking}/lib/gio/modules"
          export XDG_DATA_DIRS="${pkgs.gsettings-desktop-schemas}/share/gsettings-schemas/${pkgs.gsettings-desktop-schemas.name}:${pkgs.gtk3}/share/gsettings-schemas/${pkgs.gtk3.name}:$XDG_DATA_DIRS"
        '';
      };
    };
}
