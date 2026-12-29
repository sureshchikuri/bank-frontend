import { useProducts } from "../hooks/products";
import { useQuote } from "../hooks/quote";
import { values } from "../types/format";
import { useState } from "react";
import { Button, Alert } from "@mui/material";
import { extra, notify, cache } from "../api/client";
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
function More({ query }: { query: ReturnType<typeof useProducts> }) {
  return query.hasNextPage ? (
    <Button disabled={query.isFetching} onClick={() => query.fetchNextPage()}>
      Load more
    </Button>
  ) : null;
}
export function Products({ loan = false }: { loan?: boolean }) {
  const path = loan ? "/loans" : "/fixed-deposits",
    a = useAccounts(),
    op = useOperation();
  const [id, set] = useState(""),
    [close, ask] = useState<Row>(),
    [params, change] = useState<Record<string, string>>({});
  const list = useProducts(path),
    schedule = useData<Row[]>(
      loan && id ? path + "/" + id + "/installments" : "",
    );
  const pending = schedule.data?.find((r) =>
    ["PENDING", "DUE", "OVERDUE", "UNPAID"].includes(String(r.status)),
  );
  const preview = useQuote(loan, params);
  const quote = useData<Row>(
    close ? path + "/" + close.id + "/closure-preview" : "",
  );
  const offer = quote.data;
  const eligible =
    offer &&
    !quote.isFetching &&
    !quote.isError &&
    Number.isFinite(offer.penalty) &&
    Number.isFinite(offer.payout) &&
    Number(offer.payout) > 0;
  const rows = list.data?.pages.flat() ?? [];
  return (
    <>
      <section>
        <form
          onChange={(e) => change(values(e.currentTarget))}
          onSubmit={async (e) => {
            e.preventDefault();
            const v = values(e.currentTarget);
            if (
              !preview.data ||
              v.principal !== params.principal ||
              v.tenureMonths !== params.tenureMonths ||
              v.type !== params.type
            )
              return;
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
          <div aria-live="polite">
            {preview.data ? (
              <>
                <strong>
                  {loan ? "Monthly EMI" : "Maturity value"} ·{" "}
                  {money(preview.data.value)}
                </strong>
                <p>
                  Annual rate {preview.data.annualRate}%{" "}
                  {preview.data.maturesOn &&
                    " · Matures " + preview.data.maturesOn}
                </p>
                <small>
                  Indicative quote. The bank verifies the terms again when
                  processing your request.
                </small>
              </>
            ) : preview.error ? (
              <>
                <p>No bank quote available for these terms.</p>
                <Button type="button" onClick={() => preview.retry()}>
                  Retry quote
                </Button>
              </>
            ) : (
              <p>
                {preview.valid
                  ? "Checking bank rates…"
                  : "Enter a valid amount and tenure for a bank quote."}
              </p>
            )}
          </div>
          <Button
            variant="contained"
            type="submit"
            disabled={op.busy || !preview.data}
          >
            {loan ? "Apply for loan" : "Open deposit"}
          </Button>
        </form>
      </section>
      <section>
        <Status query={list} />
        <Table
          rows={rows}
          fields={
            loan
              ? "id type principal tenureMonths status"
              : "id principal annualRate maturesOn status payoutAmount"
          }
          action={(r) => (
            <Button
              disabled={!loan && r.status !== "ACTIVE"}
              onClick={() => (loan ? set(String(r.id)) : ask(r))}
            >
              {loan ? "Schedule" : "Close"}
            </Button>
          )}
        />
        <More query={list} />
        {close && (
          <Modal title="Close deposit early?" close={() => ask(undefined)}>
            {eligible ? (
              <>
                <p>
                  Deposit #{close.id} · {offer.businessDate}
                </p>
                <p>
                  Interest earned {money(offer.interest)} at{" "}
                  {offer.effectiveAnnualRate}%
                </p>
                <p>Policy penalty · {offer.penaltyPoints} percentage points</p>
                <p>Interest reduction · {money(offer.penalty)}</p>
                <strong>Net payout · {money(offer.payout)}</strong>
                <p>Closing this deposit is permanent.</p>
              </>
            ) : quote.isFetching ? (
              <p>Checking payout…</p>
            ) : (
              <Alert severity="warning">
                No current payout available. Closure is disabled.
              </Alert>
            )}
            <Button
              disabled={op.busy || !eligible}
              onClick={async () => {
                const fresh = await quote.refetch();
                if (
                  !fresh.isSuccess ||
                  !offer ||
                  [
                    "businessDate",
                    "payout",
                    "interest",
                    "penalty",
                    "penaltyPoints",
                    "effectiveAnnualRate",
                  ].some((k) => fresh.data?.[k] !== offer[k])
                ) {
                  notify(
                    "Quote changed or unavailable. Review the payout again.",
                  );
                  return;
                }
                const result = await op.send(
                  path + "/" + close.id + "/premature-closure",
                );
                if (result) {
                  ask(undefined);
                  notify(
                    "Deposit closed · " +
                      money(result.amount) +
                      " · Reference " +
                      result.transactionId,
                  );
                }
              }}
            >
              Confirm closure
            </Button>
          </Modal>
        )}
        {loan && id && (
          <>
            <Status query={schedule} />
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
  const q = useProducts("/cards");
  const cards = q.data?.pages.flat() ?? [];
  return (
    <>
      <Status query={q} />
      {q.isSuccess && !cards.length && <p>No cards issued.</p>}
      <div className="grid">
        {cards.map((card) => (
          <CardPanel key={card.id} card={card} />
        ))}
      </div>
      <More query={q} />
    </>
  );
}
function CardPanel({ card }: { card: Row }) {
  const id = card.id,
    [dialog, show] = useState(""),
    op = useOperation();
  return (
    <section>
      <div className="account">
        {card.type} · {card.status}
        <h2>••••　••••　••••　{String(card.lastFour).slice(-4)}</h2>Expiry ·{" "}
        {card.expiry || "Unavailable"}
      </div>
      <p>
        Card ID {id} · Daily limit {money(card.dailyLimit)}
      </p>
      {card.status === "ACTIVE" && (
        <>
          <Button
            disabled={op.busy}
            onClick={() => {
              if (
                confirm(
                  "Block card ending " +
                    String(card.lastFour).slice(-4) +
                    "? An administrator must authorize reactivation.",
                )
              )
                void op.send("/cards/" + id + "/block");
            }}
          >
            Block
          </Button>
          {["Change PIN", "Reduce daily limit"].map((x) => (
            <Button key={x} disabled={op.busy} onClick={() => show(x)}>
              {x}
            </Button>
          ))}
        </>
      )}
      {card.status === "INACTIVE" && (
        <Button disabled={op.busy} onClick={() => show("Activate")}>
          Activate
        </Button>
      )}
      {card.status === "BLOCKED" && (
        <p>
          Contact the bank to authorize a reset for card #{id}. After approval,
          activate with a new PIN.
        </p>
      )}
      {dialog && (
        <Modal title={dialog} close={() => show("")}>
          <form
            autoComplete="off"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = e.currentTarget,
                limit = dialog === "Reduce daily limit";
              const data = values(f);
              if (
                limit &&
                (!(Number(data.dailyLimit) > 0) ||
                  Number(data.dailyLimit) >= Number(card.dailyLimit))
              ) {
                f.reset();
                notify("Enter a positive amount below the current limit.");
                return;
              }
              if (data.currentPin && data.currentPin === data.pin) {
                f.reset();
                notify("Choose a different PIN.");
                return;
              }
              const request = op.send(
                "/cards/" +
                  id +
                  "/" +
                  (limit
                    ? "daily-limit"
                    : dialog === "Activate"
                      ? "activate"
                      : "pin"),
                data,
              );
              f.reset();
              if (await request) {
                show("");
                notify("Card updated");
              } else {
                show("");
                void cache.invalidateQueries({
                  queryKey: ["products", "/cards"],
                });
              }
            }}
          >
            {dialog !== "Activate" && (
              <>
                <p>Three incorrect attempts block the card.</p>
                <label>
                  Current PIN
                  <input
                    type="password"
                    name="currentPin"
                    required
                    autoComplete="off"
                    inputMode="numeric"
                    pattern="[0-9]{4}"
                    maxLength={4}
                  />
                </label>
              </>
            )}
            {dialog === "Reduce daily limit" && (
              <p>
                Only reductions are supported. You cannot raise this limit here.
              </p>
            )}
            <label>
              {dialog === "Reduce daily limit" ? "New limit" : "New PIN"}
              <input
                type="password"
                autoComplete="off"
                required
                name={dialog === "Reduce daily limit" ? "dailyLimit" : "pin"}
                pattern={
                  dialog === "Reduce daily limit"
                    ? "[0-9]+([.][0-9]{1,2})?"
                    : "[0-9]{4}"
                }
              />
            </label>
            <Button disabled={op.busy} type="submit">
              Save
            </Button>
          </form>
        </Modal>
      )}
    </section>
  );
}
