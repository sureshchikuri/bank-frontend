import { values } from "../types/format";
import { range } from "../types/format";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert, Button } from "@mui/material";
import { get, notify } from "../api/client";
import { useQuery } from "@tanstack/react-query";
import { useAccounts, useData, useProfile, useOperation } from "../hooks/data";
import { money } from "../types";
import { Modal, Status, Table } from "../components/Common";
import { useAuth } from "../context/session";
import { statementPages, type Statement } from "../statement";
export function AccountsPage({ dashboard = false }: { dashboard?: boolean }) {
  const a = useAccounts(),
    profile = useProfile(),
    op = useOperation(),
    [open, set] = useState(false);
  const recent = useQuery({
    queryKey: ["recent", a.data?.map((x) => x.id)],
    enabled: dashboard && !!a.data,
    queryFn: async () => {
      const lists = await Promise.all(
        a.data!.map((x) =>
          get<Statement>("/accounts/" + x.id + "/statement", {
            ...range(),
            size: 5,
            page: 0,
          }),
        ),
      );
      return lists
        .flatMap((l) => l.content)
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
        .slice(0, 5);
    },
  });
  const verified = profile.data?.kycStatus === "VERIFIED";
  return (
    <>
      <Status query={a} />
      <div className="grid">
        {a.data?.map((x) => (
          <Link
            className="account"
            key={x.id}
            to={"/accounts/" + x.accountNumber}
          >
            {x.type} · {x.status}
            <h2>{money(x.balance)}</h2>
            {x.accountNumber}　→
          </Link>
        ))}
      </div>
      {!a.data?.length && <p>No accounts to display.</p>}
      {dashboard ? (
        <section>
          <h2>Recent activity</h2>
          <Status query={recent} />
          {recent.data && (
            <Table rows={recent.data} fields="createdAt transactionId amount" />
          )}
          <Link to="/accounts">Manage accounts →</Link>
        </section>
      ) : (
        <>
          {!verified && (
            <Alert severity="info">
              Complete your <Link to="/profile">profile</Link> and wait for
              verified KYC to open an account.
            </Alert>
          )}
          <Button
            variant="contained"
            disabled={!verified}
            onClick={() => set(true)}
          >
            Open account
          </Button>
          {open && (
            <Modal title="New account" close={() => set(false)}>
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (await op.send("/accounts", values(e.currentTarget)))
                    set(false);
                }}
              >
                <label>
                  Account type
                  <select name="type">
                    <option>SAVINGS</option>
                    <option>CURRENT</option>
                  </select>
                </label>
                <Button type="submit" disabled={op.busy}>
                  Create account
                </Button>
              </form>
            </Modal>
          )}
        </>
      )}
    </>
  );
}
export function Cash({ id }: { id?: number }) {
  const [mode, set] = useState(""),
    op = useOperation();
  return (
    <>
      {["Deposit", "Withdraw"].map((x) => (
        <Button key={x} disabled={op.busy} onClick={() => set(x)}>
          {x}
        </Button>
      ))}
      {mode && (
        <Modal title={mode} close={() => set("")}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const v = values(e.currentTarget);
              if (
                await op.send("/admin/cash/" + mode.toLowerCase(), {
                  accountId: id || Number(v.accountId),
                  amount: v.amount,
                })
              ) {
                notify(mode + " completed");
                set("");
              }
            }}
          >
            {!id && (
              <label>
                Account ID
                <input name="accountId" required pattern="[1-9][0-9]*" />
              </label>
            )}
            <label>
              Amount
              <input
                required
                type="number"
                name="amount"
                min=".01"
                step=".01"
              />
            </label>
            <Button type="submit" disabled={op.busy}>
              Confirm {mode}
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
export function AccountDetailsPage() {
  const { number } = useParams(),
    a = useAccounts(),
    account = a.data?.find((x) => x.accountNumber === number);
  const [dates, set] = useState(range()),
    [page, go] = useState(0);
  const q = useData<Statement>(
    account ? "/accounts/" + account.id + "/statement" : "",
    { ...dates, page, size: 10 },
  );
  const pages = q.data ? statementPages(q.data, page) : null;
  if (!account)
    return <p>{a.isLoading ? "Loading…" : "Account unavailable"}</p>;
  return (
    <section>
      <h2>
        {number} · {money(account.balance)}
      </h2>
      Account ID {account.id}
      <p>Cash deposits and withdrawals are handled by an administrator.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const { from, to } = values(e.currentTarget);
          if (from > to) return notify("Choose a valid date range");
          set(range(from, to));
          go(0);
        }}
      >
        {["from", "to"].map((k) => (
          <label key={k}>
            {k}
            <input required name={k} type="date" />
          </label>
        ))}
        <Button type="submit">Filter statement</Button>
      </form>
      <Status query={q} />
      {q.data && (
        <>
          <Table
            rows={q.data.content}
            fields="createdAt transactionId amount"
          />
          <Button disabled={!page} onClick={() => go(page - 1)}>
            Previous
          </Button>
          {pages === null ? "Page count unavailable" : pages === 0 ? "0 pages" : `Page ${page + 1} of ${pages}`}
          <Button
            disabled={pages === null || page + 1 >= pages}
            onClick={() => go(page + 1)}
          >
            Next
          </Button>
        </>
      )}
    </section>
  );
}
export function DashboardPage() {
  return useAuth().user?.admin ? (
    <section>
      <h2>Cash counter</h2>
      <Cash />
    </section>
  ) : (
    <AccountsPage dashboard />
  );
}
export function ProfilePage() {
  const p = useProfile(),
    op = useOperation(),
    c = p.data;
  const mask = (s?: string) =>
    s ? "•••• •••• " + s.slice(-4) : "Withheld by bank";
  return (
    <section>
      <Status query={p} />
      {c ? (
        <>
          <h2>{c.fullName}</h2>KYC · {c.kycStatus}
          <p>
            {c.dateOfBirth} · {c.phone}
          </p>
          <p>{c.address}</p>PAN · {mask(c.pan)}
          <p>Aadhaar · {mask(c.aadhaar)}</p>
        </>
      ) : (
        c === null && (
          <form
            autoComplete="off"
            onSubmit={async (e) => {
              e.preventDefault();
              await op.send("/customers/me", values(e.currentTarget));
            }}
          >
            {Object.entries({
              fullName: "Full name",
              dateOfBirth: "Date of birth",
              phone: "Phone",
              address: "Address",
              pan: "PAN",
              aadhaar: "Aadhaar",
            }).map(([k, l]) => (
              <label key={k}>
                {l}
                <input
                  required
                  name={k}
                  type={
                    k === "dateOfBirth"
                      ? "date"
                      : ["pan", "aadhaar"].includes(k)
                        ? "password"
                        : "text"
                  }
                />
              </label>
            ))}
            <Button type="submit" disabled={op.busy}>
              Create profile
            </Button>
          </form>
        )
      )}
    </section>
  );
}
