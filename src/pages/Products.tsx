import { estimate } from "../estimates";
import { values } from "../types/format";
import { useState } from "react";
import { Button, Alert } from "@mui/material";
import { extra, notify } from "../api/client";
import { useAccounts, useData, useOperation } from "../hooks/data";
import {
  Modal,
  Source,
  Status,
  Table,
  Unavailable,
} from "../components/Common";
import { money, type Row } from "../types";
export function ChequesPage() {
  const q = useData<Row[]>("/cheques"),
    op = useOperation();
  return (
    <section>
      {!extra && <Unavailable />}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget;
          if (extra && (await op.send("/cheques", values(f)))) f.reset();
        }}
      >
        {["drawerAccountNumber", "chequeNumber", "amount", "chequeDate"].map(
          (k) => (
            <label key={k}>
              {k.replace(/[A-Z]/g, (c) => " " + c.toLowerCase())}
              <input
                name={k}
                required
                type={
                  k === "chequeDate"
                    ? "date"
                    : k === "amount"
                      ? "number"
                      : "text"
                }
                min=".01"
                step=".01"
              />
            </label>
          ),
        )}
        <Button disabled={!extra || op.busy} type="submit">
          Deposit cheque
        </Button>
      </form>
      <Status query={q} />
      <Table rows={q.data || []} fields="id number status bounceReason" />
    </section>
  );
}
function Lookup({ set, label }: { set: (id: string) => void; label: string }) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        set(values(e.currentTarget).id);
      }}
    >
      <label>
        {label} ID
        <input name="id" required pattern="[1-9][0-9]*" />
      </label>
      <Button type="submit">Look up {label}</Button>
    </form>
  );
}
export function Products({ loan = false }: { loan?: boolean }) {
  const path = loan ? "/loans" : "/fixed-deposits",
    a = useAccounts(),
    op = useOperation();
  const [id, set] = useState(""),
    [close, ask] = useState<Row>(),
    [params, change] = useState<Record<string, string>>({});
  const list = useData<Row[]>(!loan || extra ? path : ""),
    one = useData<Row>(loan && id ? path + "/" + id : ""),
    schedule = useData<Row[]>(
      loan && id ? path + "/" + id + "/installments" : "",
    );
  const pending = schedule.data?.find((r) =>
    ["PENDING", "DUE", "OVERDUE", "UNPAID"].includes(String(r.status)),
  );
  const illustration = estimate(loan, params);
  const preview = useData<Row>(
    extra && Number(params.principal) > 0 && Number(params.tenureMonths) > 0
      ? path + "/preview"
      : "",
    params,
  );
  const quote = useData<Row>(
    extra && close ? path + "/" + close.id + "/closure-preview" : "",
  );
  const rows = list.data || (one.data ? [one.data] : []);
  return (
    <>
      <section>
        <form
          onChange={(e) => change(values(e.currentTarget))}
          onSubmit={async (e) => {
            e.preventDefault();
            const v = values(e.currentTarget);
            const r = await op.send(path, {
              accountId: Number(v.accountId),
              principal: v.principal,
              ...(loan
                ? { type: v.type, tenureMonths: Number(v.tenureMonths) }
                : { tenureDays: Number(v.tenureMonths) * 30 }),
            });
            if (r) {
              notify("Submitted · ID " + r.id);
              if (loan) set(String(r.id));
            }
          }}
        >
          <Source accounts={a.data} />
          {loan && (
            <label>
              Loan type
              <select name="type">
                <option>PERSONAL</option>
                <option>HOME</option>
                <option>VEHICLE</option>
              </select>
            </label>
          )}
          <label>
            Amount
            <input
              name="principal"
              required
              type="number"
              min={loan ? "0.01" : "1000"}
              max={loan ? undefined : "10000000"}
              step=".01"
            />
          </label>
          <label>
            Tenure in months
            <input
              required
              type="number"
              name="tenureMonths"
              min="1"
              max={loan ? 600 : 122}
            />
          </label>
          {!loan && (
            <span>
              Each month represents 30 days ·{" "}
              {Number(params.tenureMonths || 0) * 30} days
            </span>
          )}
          {!extra && (
            <label>
              Illustrative annual rate (%)
              <input
                name="rate"
                type="number"
                min="0"
                max="100"
                step="0.0001"
              />
            </label>
          )}
          {preview.data ? (
            <b>
              {loan ? "Monthly EMI" : "Maturity value"}{" "}
              {money(preview.data[loan ? "emi" : "maturityAmount"])}
            </b>
          ) : (
            <small>
              {illustration
                ? "Estimated " +
                  (loan ? "monthly EMI" : "maturity value") +
                  " · " +
                  money(illustration) +
                  " at your assumed rate. Actual terms may differ."
                : "Enter an amount, tenure and rate for an estimate."}
            </small>
          )}
          <Button variant="contained" type="submit" disabled={op.busy}>
            {loan ? "Apply for loan" : "Open deposit"}
          </Button>
        </form>
      </section>
      <section>
        {loan && !extra && <Lookup label="Loan" set={set} />}
        <Status query={loan && !extra ? one : list} />
        <Table
          rows={rows}
          fields={
            loan
              ? "id type principal tenureMonths status"
              : "id principal annualRate maturesOn status payoutAmount"
          }
          action={(r) => (
            <Button onClick={() => (loan ? set(String(r.id)) : ask(r))}>
              {loan ? "Schedule" : "Close"}
            </Button>
          )}
        />
        {close && (
          <Modal title="Close deposit early?" close={() => ask(undefined)}>
            {quote.data ? (
              <p>Penalty {money(quote.data.penalty)}</p>
            ) : (
              <Alert severity="warning">
                Penalty unavailable. Closure is disabled until a quote is
                available.
              </Alert>
            )}
            <Button
              disabled={op.busy || quote.data?.penalty == null}
              onClick={async () => {
                if (await op.send(path + "/" + close.id + "/premature-closure"))
                  ask(undefined);
              }}
            >
              Confirm closure
            </Button>
          </Modal>
        )}
        {loan && id && (
          <>
            <h2>Repayment schedule · {id}</h2>
            <Table
              rows={schedule.data || []}
              fields="number dueDate principal interest amount status"
            />
            <Button
              disabled={!pending || op.busy}
              onClick={() =>
                op.send(
                  path + "/" + id + "/installments/" + pending?.number + "/pay",
                )
              }
            >
              Pay next EMI
            </Button>
          </>
        )}
      </section>
    </>
  );
}
export function CardsPage() {
  const [id, set] = useState(""),
    [dialog, show] = useState(""),
    op = useOperation();
  const q = useData<Row>(id ? "/cards/" + id : ""),
    card = q.data;
  return (
    <section>
      <Lookup label="Card" set={set} />
      <Status query={q} />
      {card && (
        <>
          <div className="account">
            {card.type} · {card.status}
            <h2>••••　••••　••••　{String(card.lastFour).slice(-4)}</h2>Expiry ·{" "}
            {card.expiry || "Unavailable"}
          </div>
          <Button
            disabled={op.busy}
            onClick={() => op.send("/cards/" + id + "/block")}
          >
            Block
          </Button>
          <Button
            disabled={op.busy || !extra}
            onClick={() => op.send("/cards/" + id + "/unblock")}
          >
            Unblock
          </Button>
          {["Activate", "Change PIN", "Daily limit"].map((x) => (
            <Button
              key={x}
              disabled={x !== "Activate" && !extra}
              onClick={() => show(x)}
            >
              {x}
            </Button>
          ))}
          {!extra && (
            <p>
              For PIN resets, contact an administrator before reactivation.
              Limit changes are unavailable.
            </p>
          )}
          {dialog && (
            <Modal title={dialog} close={() => show("")}>
              <form
                autoComplete="off"
                onSubmit={async (e) => {
                  e.preventDefault();
                  const f = e.currentTarget,
                    limit = dialog === "Daily limit";
                  const request = op.send(
                    "/cards/" +
                      id +
                      "/" +
                      (limit
                        ? "daily-limit"
                        : dialog === "Activate"
                          ? "activate"
                          : "pin"),
                    values(f),
                  );
                  f.reset();
                  if (await request) {
                    show("");
                    notify("Card updated");
                  }
                }}
              >
                <label>
                  {dialog === "Daily limit" ? "New limit" : "New PIN"}
                  <input
                    type="password"
                    autoComplete="off"
                    required
                    name={dialog === "Daily limit" ? "dailyLimit" : "pin"}
                    pattern={
                      dialog === "Daily limit" ? "[1-9][0-9]*" : "[0-9]{4}"
                    }
                  />
                </label>
                <Button disabled={op.busy} type="submit">
                  Save
                </Button>
              </form>
            </Modal>
          )}
        </>
      )}
    </section>
  );
}
