import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { ConfigurationError } from "./components/pages/ConfigurationError";
import { AuthProvider } from "./contexts/AuthContext";
import { supabaseConfig } from "./lib/supabaseClient";
import "./styles/globals.css";

// Fail closed: a deployed build without Supabase configuration cannot verify
// sign-in, so it shows a locked page instead of opening the app with no login.
// Only the local dev server (npm run dev) may run without it, on seed data.
const lockedForMissingConfig = !supabaseConfig.isConfigured && !import.meta.env.DEV;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {lockedForMissingConfig ? (
      <ConfigurationError detail={supabaseConfig.configurationError} />
    ) : (
      <AuthProvider>
        <App />
      </AuthProvider>
    )}
  </React.StrictMode>,
);
