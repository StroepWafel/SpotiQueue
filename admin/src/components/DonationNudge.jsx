import { useState } from 'react';
import {
  ADMIN_DONATION_DISMISS_KEY,
  dismissAdminDonationFor30Days,
  isAdminDonationDismissed
} from '@shared/donationAdmin.js';
import { SPONSOR_URL } from '@shared/donation.cjs';

export { ADMIN_DONATION_DISMISS_KEY };

export default function DonationNudge() {
  const [hidden, setHidden] = useState(() => isAdminDonationDismissed());

  if (hidden) return null;

  return (
    <motionBar className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-4 py-2 text-sm text-foreground">
      <p className="min-w-0">
        SpotiQueue is open source.{' '}
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className="font-medium underline">
          Support upstream development
        </a>
      </p>
      <button
        type="button"
        className="shrink-0 text-xs text-muted-foreground hover:text-foreground"
        onClick={() => {
          dismissAdminDonationFor30Days();
          setHidden(true);
        }}
      >
        Dismiss
      </button>
    </motionBar>
  );
}

function motionBar({ className, children }) {
  return <div className={className}>{children}</div>;
}