import { useState } from "react";
import { mockCredentials, mockPartnerAnswersDaily, mockPartnerJoins, mockPartnerRolls, mockPartnerThinks, mockSkipDay } from "@/api/mock";
import { switchDevice, useApp, refresh } from "@/state/store";

/** Mock mode only: stand in for the other Partner and the clock. Not translated on purpose. */
export default function DevBar() {
  const creds = useApp((s) => s.creds);
  const view = useApp((s) => s.view);
  const [open, setOpen] = useState(false);
  if (!creds) return null;
  const both = mockCredentials(creds.spaceId);
  const otherP = creds.partner === 0 ? 1 : 0;
  const act = (fn: () => void | Promise<void>) => async () => {
    await fn();
    await refresh(true);
  };
  return (
    <details className="devbar" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>Mock · as {view?.partners[creds.partner].name ?? `Partner ${creds.partner}`}</summary>
      <div className="row-wrap">
        {view?.status === "waiting" && <button type="button" onClick={act(() => mockPartnerJoins(creds.spaceId))}>Partner joins</button>}
        {both?.[1] && <button type="button" onClick={() => void switchDevice(both[creds.partner === 0 ? 1 : 0]!)}>View as other</button>}
        <button type="button" onClick={act(() => mockSkipDay(creds.spaceId))}>Skip a day</button>
        <button type="button" onClick={act(() => mockPartnerAnswersDaily(creds.spaceId, otherP))}>They answer daily</button>
        <button type="button" onClick={act(() => mockPartnerRolls(creds.spaceId, otherP))}>They roll</button>
        <button type="button" onClick={act(() => mockPartnerThinks(creds.spaceId, creds.partner))}>They think of me</button>
      </div>
    </details>
  );
}
