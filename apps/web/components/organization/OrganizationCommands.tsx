'use client';
import { useRef, useState, type ReactNode } from 'react';
import { organizationRequiresProof } from '@tuheng/domain';
import { credentialCardLimit, type DeliveryKind } from '@tuheng/contracts';
import { useCredentialReceipt } from '../identity/CredentialReceipt';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { FormDrawer, FormFeedback } from '../identity/FormDrawer';
import { Dialog } from '../identity/Dialog';
import { identityRequest, IdentityRequestError } from '../identity/client';
import { Reauthentication, type ReauthenticationHandle } from '../identity/Reauthentication';
import { OrganizationCreate } from '../identity/OrganizationCreate';
import { SchoolRow, PersonRow } from '../identity/OrganizationRows';
import type { OrganizationIdentity, Person, School } from '../identity/organization-types';
import { Context, useOrganizationCommands } from './command-context';
export function OrganizationCommands({
  identity,
  schoolId,
  children,
}: {
  identity: OrganizationIdentity;
  schoolId: string;
  children: ReactNode;
}) {
  const router = useRouter(),
    auth = useRef<ReauthenticationHandle>(null),
    inFlight = useRef(false);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [message, setMessage] = useState(''),
    [delivery, setDelivery] = useState('');
  const [batch, setBatch] = useState<{ id: string; kind: DeliveryKind; count: number }>();
  const [batchModal, setBatchModal] = useState(false);
  const receipt = useCredentialReceipt(auth);
  async function command(operation: string, data: Record<string, unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    setMessage('');
    setDelivery('');
    setBatch(undefined);
    receipt.clearError();
    try {
      const sensitive = organizationRequiresProof(operation, data);
      const proof = sensitive ? await auth.current?.request() : undefined;
      if (sensitive && !proof) return;
      const result = await identityRequest(
        '/api/organization/' + operation,
        { schoolId, ...data, proof },
        'STAFF',
      );
      setMessage(
        operation === 'batch-set-account-active'
          ? `已${data.active ? '启用' : '停用'} ${result.count} 位账号，${result.unchanged} 位已是目标状态。`
          : operation === 'batch-class-membership'
            ? `已加入 ${result.joined} 位学生。`
            : operation === 'batch-remove-members'
              ? `已移出 ${result.count} 位学生。`
              : operation === 'batch-transfer-members'
                ? `已转班 ${result.count} 位学生。`
                : '操作已保存。',
      );
      if (result.credentialBatchId) {
        const area =
          identity.kind === 'SITE_ADMIN'
            ? 'admin'
            : identity.kind === 'SCHOOL_ADMIN'
              ? 'school'
              : 'teacher';
        setBatch({
          id: result.credentialBatchId,
          kind: result.credentialKind,
          count: result.count ?? result.created ?? 1,
        });
        if (operation === 'batch-reset-password') setBatchModal(true);
        setDelivery(
          '/' +
            area +
            '/delivery?' +
            new URLSearchParams({
              schoolId: result.school?.id ?? String(data.schoolId ?? schoolId),
              batchId: result.credentialBatchId,
            }),
        );
      }
      router.refresh();
      return result;
    } catch (e) {
      if (e instanceof IdentityRequestError && e.code === 'RECENT_AUTH_REQUIRED')
        auth.current?.invalidate();
      setError((e as Error).message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  const clear = () => {
    setError('');
    receipt.clearError();
    setMessage('');
    setDelivery('');
    setBatch(undefined);
  };
  const notice =
    !batchModal && (message || error || receipt.error) ? (
      <div className="org-toast" role={error || receipt.error ? 'alert' : 'status'}>
        <span>{error || receipt.error || message}</span>
        {delivery && <Link href={delivery}>领取初始凭据</Link>}
        {batch && batch.count <= credentialCardLimit && (
          <button
            type="button"
            className="button primary"
            disabled={receipt.busy}
            onClick={() => void receipt.receive(batch.id, batch.kind, 'cards')}
          >
            立即查看并复制初始凭据
          </button>
        )}
        <button type="button" aria-label="关闭提示" onClick={clear}>
          ×
        </button>
      </div>
    ) : null;
  return (
    <Context.Provider value={{ command, busy, identity, schoolId }}>
      <FormFeedback.Provider value={{ error, clear, notice }}>
        {children}
        <div className="org-global-feedback">{notice}</div>
        {batch && (
          <Dialog open={batchModal} title="批量重置完成" onClose={() => setBatchModal(false)}>
            <p>已重置 {batch.count} 位账号的临时密码。新凭据已汇总到同一批次。</p>
            {receipt.error && <p role="alert">{receipt.error}</p>}
            <div className="row-actions">
              {batch.count <= credentialCardLimit && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={receipt.busy}
                  onClick={() => {
                    setBatchModal(false);
                    void receipt.receive(batch.id, batch.kind, 'cards');
                  }}
                >
                  立即查看交付卡
                </button>
              )}
              <button
                type="button"
                className="button primary"
                disabled={receipt.busy}
                onClick={() => void receipt.receive(batch.id, batch.kind, 'xlsx')}
              >
                下载凭据 Excel
              </button>
            </div>
          </Dialog>
        )}
        {receipt.dialog}
        <Reauthentication ref={auth} />
      </FormFeedback.Provider>
    </Context.Provider>
  );
}
export function CreateAccount({ tab }: { tab: 'schools' | 'teachers' | 'students' }) {
  return <OrganizationCreate tab={tab} {...useOrganizationCommands()} />;
}
export function PersonActions({ person, selection }: { person: Person; selection?: ReactNode }) {
  return (
    <PersonRow
      person={person}
      selection={selection}
      student={person.kind === 'STUDENT'}
      {...useOrganizationCommands()}
    />
  );
}
export function SchoolActions({ school }: { school: School }) {
  return <SchoolRow school={school} {...useOrganizationCommands()} />;
}
export function CommandForm({
  label,
  operation,
  data = {},
  children,
  confirm,
  primary = false,
  initiallyOpen = false,
  submitLabel,
  onSaved,
}: {
  label: string;
  operation: string;
  data?: Record<string, unknown>;
  children?: ReactNode;
  confirm?: string;
  primary?: boolean;
  initiallyOpen?: boolean;
  submitLabel?: string;
  onSaved?: () => void;
}) {
  const { command, busy } = useOrganizationCommands();
  return (
    <FormDrawer
      trigger={label}
      title={label}
      busy={busy}
      primary={primary}
      initiallyOpen={initiallyOpen}
    >
      {(done) => (
        <form
          className="identity-dialog-form org-command-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(e.currentTarget));
            if (values.fromTeacherId === '') delete values.fromTeacherId;
            if (await command(operation, { ...data, ...values })) {
              done();
              onSaved?.();
            }
          }}
        >
          {children}
          {confirm && <p>{confirm}</p>}
          <div className="dialog-actions">
            <button type="button" className="button secondary" disabled={busy} onClick={done}>
              取消
            </button>
            <button className={confirm ? 'button danger' : 'button primary'} disabled={busy}>
              {busy ? '正在保存…' : (submitLabel ?? (confirm ? '确认' + label : '保存'))}
            </button>
          </div>
        </form>
      )}
    </FormDrawer>
  );
}
