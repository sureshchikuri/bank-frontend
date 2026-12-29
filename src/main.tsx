import { App } from "./App";
import { BrowserRouter } from "react-router-dom";
import { ThemeProvider, createTheme } from "@mui/material";
import { createRoot } from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { cache } from "./api/client";
import { Provider } from "./context/AuthContext";
createRoot(document.getElementById("root")!).render(
  <ThemeProvider
    theme={createTheme({
      palette: { primary: { main: "#00685b" } },
      shape: { borderRadius: 10 },
      typography: { button: { textTransform: "none", fontWeight: 600 } },
    })}
  >
    <BrowserRouter>
      <QueryClientProvider client={cache}>
        <Provider>
          <App />
        </Provider>
      </QueryClientProvider>
    </BrowserRouter>
  </ThemeProvider>,
);
