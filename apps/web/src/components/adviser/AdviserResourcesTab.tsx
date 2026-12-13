import { AdviserResourceAdmin } from '../AdviserResourceAdmin';

interface AdviserResourcesTabProps {
  onSlotChanged: () => void;
}

export function AdviserResourcesTab({ onSlotChanged }: AdviserResourcesTabProps) {
  return (
    <div
      role="tabpanel"
      id="adviser-panel-resources"
      aria-labelledby="adviser-tab-resources"
      className="space-y-6"
    >
      {/* Existing Schedule Management & Support Directory */}
      <AdviserResourceAdmin onSlotChanged={onSlotChanged} />
    </div>
  );
}
