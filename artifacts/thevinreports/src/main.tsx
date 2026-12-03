import { createRoot } from "react-dom/client";
import { setBaseUrl } from "@workspace/api-client-react";
import App from "./App";
import "./index.css";

// In split deployments (for example Vercel + Render), point API calls at the
// backend origin. Leave this unset when frontend and API share an origin.
const apiBaseUrl = import.meta.env.VITE_API_BASE_URL as string | undefined;
if (apiBaseUrl?.trim()) {
  setBaseUrl(apiBaseUrl.trim());
}

createRoot(document.getElementById("root")!).render(<App />);
