import { Button } from "@mui/material";
import { useOperation } from "../hooks/data";
import { notify } from "../api/client";
import { values } from "../types/format";
export function CardReset() {
  const op = useOperation();
  return (
    <section>
      <p>
        Verify the cardholder’s identity through the bank’s approved process
        before authorizing a reset. The customer chooses the new PIN after
        authorization.
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const f = e.currentTarget,
            { card, owner } = values(f);
          if (
            !Number.isSafeInteger(Number(owner)) ||
            !Number.isSafeInteger(Number(card))
          )
            return notify("Check the IDs.");
          if (
            !confirm(
              "Authorize reactivation for blocked card #" +
                card +
                " owned by customer user #" +
                owner +
                "?",
            )
          )
            return;
          if (
            await op.send("/admin/cards/" + card + "/authorize-reset", {
              ownerId: Number(owner),
            })
          ) {
            f.reset();
            notify("Reset authorized. The customer can now activate the card.");
          }
        }}
      >
        <label>
          Card ID
          <input name="card" required pattern="[1-9][0-9]*" />
        </label>
        <label>
          Owner user ID
          <input name="owner" required pattern="[1-9][0-9]*" />
        </label>
        <Button disabled={op.busy} type="submit">
          Authorize reset
        </Button>
      </form>
    </section>
  );
}
