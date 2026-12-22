import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 5183,
    strictPort: true,
    host: "127.0.0.1",
    watch: {
      // Local Chrome test profiles and screenshot artifacts live beside the app; don't let Vite watch them.
      ignored: ["**/.chrome-*/**", "**/.shots/**", "**/src-tauri/target/**"],
    },
  },
});
