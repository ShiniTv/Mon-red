import React, { useState } from 'react';
import { UserPlus } from 'lucide-react';
import type { OperatorRow, ServiceRecordDto } from '../../types';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Primitives';

export function ticketCanAssign(status: ServiceRecordDto['status']): boolean {
  return status !== 'closed' && status !== 'cancelled';
}

export function AssignTicketButtons({
  row,
  currentUserId,
  busy,
  onTake,
  onOpenAssign,
}: {
  row: Pick<ServiceRecordDto, 'status' | 'assigned_to_user_id'>;
  currentUserId?: string;
  busy?: boolean;
  onTake: () => void;
  onOpenAssign: () => void;
}) {
  if (!ticketCanAssign(row.status)) return null;
  const mine = Boolean(currentUserId && row.assigned_to_user_id === currentUserId);
  return (
    <>
      {currentUserId && !mine && (
        <Button type="button" variant="primary" size="sm" disabled={busy} onClick={onTake}>
          Tomarme
        </Button>
      )}
      <Button type="button" variant="secondary" size="sm" disabled={busy} onClick={onOpenAssign}>
        <UserPlus className="w-3.5 h-3.5" />
        Asignar
      </Button>
    </>
  );
}

export function AssignTicketModal({
  open,
  title,
  operators,
  currentUserId,
  assignedToId,
  busy,
  onClose,
  onAssign,
}: {
  open: boolean;
  title: string;
  operators: OperatorRow[];
  currentUserId?: string;
  assignedToId?: string | null;
  busy?: boolean;
  onClose: () => void;
  onAssign: (userId: string | null) => void | Promise<void>;
}) {
  const [pendingId, setPendingId] = useState<string | null>(null);

  async function choose(userId: string | null) {
    setPendingId(userId ?? 'none');
    try {
      await onAssign(userId);
    } finally {
      setPendingId(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Asignar ticket" maxWidth="max-w-md">
      <div className="space-y-3">
        <p className="text-[length:var(--type-body)] text-[var(--text-secondary)] break-words">
          {title}
        </p>
        <div className="flex flex-col gap-2">
          {currentUserId && (
            <Button
              type="button"
              variant="primary"
              size="md"
              className="w-full justify-start"
              disabled={busy || pendingId != null}
              onClick={() => choose(currentUserId)}
            >
              Asignarme este ticket
            </Button>
          )}
          {operators.map((op) => (
            <Button
              key={op.id}
              type="button"
              variant={assignedToId === op.id ? 'primary' : 'secondary'}
              size="md"
              className="w-full justify-start"
              disabled={busy || pendingId != null}
              onClick={() => choose(op.id)}
            >
              {op.full_name}
              {assignedToId === op.id ? ' · actual' : ''}
            </Button>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="md"
            className="w-full justify-start"
            disabled={busy || pendingId != null || !assignedToId}
            onClick={() => choose(null)}
          >
            Dejar sin asignar
          </Button>
        </div>
        <div className="flex justify-end">
          <Button type="button" variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </div>
    </Modal>
  );
}
