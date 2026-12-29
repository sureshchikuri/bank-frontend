import { useState, useEffect } from "react";
import {
  Routes,
  Route,
  NavLink,
  Navigate,
  Outlet,
  useLocation,
} from "react-router-dom";
import { AppBar, Button, Toolbar, Snackbar } from "@mui/material";
import { useAuth } from "./context/session";
import { LoginPage, RegisterPage } from "./pages/Auth";
import {
  DashboardPage,
  AccountsPage,
  AccountDetailsPage,
  ProfilePage,
} from "./pages/Accounts";
import { TransferPage } from "./pages/Transfer";
import { Products, ChequesPage, CardsPage } from "./pages/Products";
import { CardReset } from "./pages/CardReset";
import { AdminPage, ReportsPage } from "./pages/Operations";
import { MonitoringPage } from "./pages/Monitoring";
import "./index.css";
function ProtectedRoute() {
  return useAuth().user ? <Outlet /> : <Navigate to="/login" replace />;
}
function AdminRoute() {
  return useAuth().user?.admin ? (
    <Outlet />
  ) : (
    <Navigate to="/dashboard" replace />
  );
}
const customer = {
  accounts: "Accounts",
  transfer: "Transfer",
  cheques: "Cheques",
  deposits: "Fixed deposits",
  loans: "Loans",
  cards: "Cards",
  profile: "Profile",
};
const admin = {
  "admin/customers": "KYC approvals",
  "admin/loans": "Loan approvals",
  "admin/accounts": "Frozen accounts",
  "admin/card-reset": "Card resets",
  "admin/cheques": "Cheque clearing",
  "admin/monitoring": "Transaction monitoring",
};
function Layout() {
  const { user, logout } = useAuth(),
    path = useLocation().pathname.slice(1);
  const links: Record<string, string> = {
    dashboard: "Dashboard",
    ...(user?.admin ? admin : customer),
    reports: "Reports",
  };
  return (
    <>
      <AppBar position="static">
        <Toolbar>
          <strong>◈　River Bank</strong>
          <span className="identity">{user?.email}</span>
          <Button color="inherit" onClick={logout}>
            Log out
          </Button>
        </Toolbar>
      </AppBar>
      <div className="shell">
        <nav>
          {Object.entries(links).map(([url, name]) => (
            <NavLink key={url} to={"/" + url}>
              {name}
            </NavLink>
          ))}
        </nav>
        <main>
          <small>{user?.admin ? "ADMINISTRATION" : "PERSONAL BANKING"}</small>
          <h1>{links[path] || "Account details"}</h1>
          <Outlet />
        </main>
      </div>
    </>
  );
}
export function App() {
  const [notice, set] = useState("");
  useEffect(() => {
    function alert(e: Event) {
      set((e as CustomEvent).detail);
    }
    window.addEventListener("notice", alert);
    return () => window.removeEventListener("notice", alert);
  }, []);
  return (
    <>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<ProtectedRoute />}>
          <Route element={<Layout />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="accounts" element={<AccountsPage />} />
            <Route path="accounts/:number" element={<AccountDetailsPage />} />
            <Route path="transfer" element={<TransferPage />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="cheques" element={<ChequesPage />} />
            <Route path="deposits" element={<Products key="fd" />} />
            <Route path="loans" element={<Products key="loan" loan />} />
            <Route path="cards" element={<CardsPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route element={<AdminRoute />}>
              {Object.keys(admin).map((k) => (
                <Route
                  key={k}
                  path={k}
                  element={
                    k === "admin/card-reset" ? (
                      <CardReset />
                    ) : k === "admin/monitoring" ? (
                      <MonitoringPage />
                    ) : (
                      <AdminPage key={k} kind={k.split("/")[1]} />
                    )
                  }
                />
              ))}
            </Route>
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
      <Snackbar
        open={!!notice}
        message={notice}
        autoHideDuration={6000}
        onClose={() => set("")}
      />
    </>
  );
}
