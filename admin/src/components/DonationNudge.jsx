import { useState } from 'react';
import {
  ADMIN_DONATION_DISMISS_KEY,
  dismissAdminDonationFor30Days,
  isAdminDonationDismissed
} from '@shared/donationAdmin.js';
import { SPONSOR_URL } from '@shared/donation.js';

export { ADMIN_DONATION_DISMISS_KEY };

export default function DonationNudge() {
  const [hidden, setHidden] = useState(() => isAdminDonationDismissed());

  if (hidden) return null;

  return (
    <MotionBar className="relative flex shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-muted/40 px-4 py-1.5 text-xs text-foreground sm:text-sm">
      <p className="min-w-0">
        SpotiQueue is open source.{' '}
        <a href={SPONSOR_URL} target="_blank" rel="noopener noreferrer" className="font-medium text-primary underline-offset-2 hover:underline">
          Support upstream development
        </a>
      </p>
      <button
        type="button"
        className="shrink-0 rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        onClick={() => {
          dismissAdminDonationFor30Days();
          setHidden(true);
        }}
      >
        Dismiss
      </button>
    </MotionBar>
  );
}

function MotionBar({ className, children }) {
  return <div className={className}>{children}</div>;
}