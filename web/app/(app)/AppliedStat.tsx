"use client";

import { useCountEveryRole } from "./useCountEveryRole";

type Props = {
  /** Every role applied to. */
  everyRole: number;
  /** A company with a preference form, or a preference marked, counted once (lib/jobs/preferences.ts). */
  effective: number;
};

/** The Board's Applied count, the effective way unless this browser chose to count every role. */
export function AppliedStat({ everyRole, effective }: Props) {
  const [countEveryRole, setCountEveryRole] = useCountEveryRole();
  const differs = everyRole !== effective;
  const shown = countEveryRole || !differs ? everyRole : effective;
  return (
    <div>
      <dt title="Applied on ERP (from your extension) or marked applied here. A company with a preference form counts once.">
        Applied
      </dt>
      <dd>{shown}</dd>
      {differs && (
        <button
          type="button"
          className="link-undo pulse-toggle"
          onClick={() => setCountEveryRole(!countEveryRole)}
          title={countEveryRole ? "Count a company with a preference form once" : "Count each role you applied to"}
        >
          {countEveryRole ? `${effective} effective` : `${everyRole} roles`}
        </button>
      )}
    </div>
  );
}
