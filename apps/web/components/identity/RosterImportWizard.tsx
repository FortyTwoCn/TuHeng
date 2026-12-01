'use client';
import { useConfirmation } from '@tuheng/ui';
import { OrganizationSelect, type OrganizationOption } from './OrganizationSelect';
import { useEffect, useRef, useState } from 'react';
import type { RosterImportMapping as Mapping, RosterIssue, RosterRow } from '@tuheng/contracts';
import { identityMessage, identityRequest } from './client';
import { CredentialDelivery } from './CredentialDelivery';
import { Download, FileSpreadsheet, UploadCloud } from 'lucide-react';
import { RosterMappings } from './RosterMappings';
import { RosterPreviewTable } from './RosterPreviewTable';

type Preview = {
  id: string;
  fingerprint: string;
  status: string;
  mapping: Mapping;
  rosterVersion: number;
  errorCode?: string;
  result?: { completed: number; total: number; credentialBatchId?: string };
  analysis?: {
    errors: RosterIssue[];
    counts: {
      newTeachers: number;
      newClasses: number;
      newStudents: number;
      reusedStudents: number;
      skipped: number;
      total: number;
    };
    teachers: { id: string; name: string; loginId: string | null }[];
    classes: { id: string; name: string; teacherIds: string[] }[];
    teacherMatches: { group: string; teacherId: string }[];
    plan: {
      row: RosterRow;
      group: string;
      classKey: string;
      teacherId?: string;
      classId?: string;
      skip: boolean;
    }[];
  };
};
type FormatIssues = { rows: RosterRow[]; errors: RosterIssue[] };
const xlsxMime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export function RosterImportWizard({
  schoolId,
  teacher = false,
  initialOffering,
}: {
  schoolId: string;
  teacher?: boolean;
  initialOffering?: OrganizationOption;
}) {
  const confirmAction = useConfirmation();
  const columnNames = teacher
    ? ['班级', '学号', '学生姓名']
    : ['教师名', '班级', '学号', '学生姓名'];
  const [customColumns, setCustomColumns] = useState(false),
    [columns, setColumns] = useState<Record<string, number>>({});
  const [offering, setOffering] = useState(initialOffering?.id ?? ''),
    [preview, setPreview] = useState<Preview>(),
    [mapping, setMapping] = useState<Mapping>(),
    [formatIssues, setFormatIssues] = useState<FormatIssues>(),
    [message, setMessage] = useState(''),
    [busy, setBusy] = useState(false),
    [errorsOnly, setErrorsOnly] = useState(false),
    [errorFocus, setErrorFocus] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewRegion = useRef<HTMLElement>(null);
  const inFlight = useRef(false);
  const executing = !!preview && ['QUEUED', 'RUNNING'].includes(preview.status);
  const completed = preview?.status === 'SUCCEEDED';
  const hasPreflight = !!(preview?.analysis || formatIssues);
  const step = completed ? 4 : executing ? 3 : hasPreflight ? 2 : offering ? 1 : 0;
  useEffect(() => {
    if (!errorFocus) return;
    previewRegion.current?.focus({ preventScroll: true });
    previewRegion.current?.scrollIntoView({
      block: 'start',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }, [errorFocus]);
  useEffect(() => {
    if (!hasPreflight) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    const follow = (event: MouseEvent) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.shiftKey ||
        !(event.target instanceof Element)
      )
        return;
      const link = event.target.closest<HTMLAnchorElement>('a[href]');
      if (
        !link ||
        link.target === '_blank' ||
        link.hasAttribute('download') ||
        link.origin !== location.origin ||
        link.href === location.href
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      void confirmAction('离开将清除本页预检和未确认的映射。', '离开名单导入').then((ok) => {
        if (ok) {
          window.removeEventListener('beforeunload', warn);
          window.location.assign(link.href);
        }
      });
    };
    document.addEventListener('click', follow, true);
    return () => {
      window.removeEventListener('beforeunload', warn);
      document.removeEventListener('click', follow, true);
    };
  }, [hasPreflight, confirmAction]);
  function clearPreflight(clearFile = true) {
    setPreview(undefined);
    setMapping(undefined);
    setFormatIssues(undefined);
    setErrorsOnly(false);
    setErrorFocus(0);
    setMessage('');
    if (clearFile && fileInput.current) fileInput.current.value = '';
  }
  useEffect(() => {
    if (!preview?.id || !['QUEUED', 'RUNNING'].includes(preview.status)) return;
    const controller = new AbortController();
    const timer = setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      identityRequest(
        '/api/roster/status?id=' + preview.id,
        undefined,
        undefined,
        controller.signal,
      )
        .then(setPreview)
        .catch((e) => {
          if (!controller.signal.aborted) setMessage(e.message);
        });
    }, 2000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [preview?.id, preview?.status]);
  async function run(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setMessage('');
    try {
      await task();
    } catch (e) {
      setMessage((e as Error).message);
    } finally {
      setBusy(false);
      inFlight.current = false;
    }
  }
  function accept(next: Preview) {
    setPreview(next);
    setMapping(next.mapping);
  }
  function focusIssues() {
    setErrorsOnly(true);
    setErrorFocus((value) => value + 1);
  }
  async function requestWorkbook(operation: string, file: File, id?: string) {
    const params = new URLSearchParams({ schoolId, offeringId: offering, filename: file.name });
    if (id) params.set('id', id);
    if (customColumns)
      params.set(
        'columns',
        JSON.stringify(
          Object.fromEntries(columnNames.map((name, i) => [name, columns[name] ?? i + 1])),
        ),
      );
    const response = await fetch('/api/roster/' + operation + '?' + params, {
      method: 'POST',
      headers: { 'Content-Type': xlsxMime },
      body: file,
    });
    if (!response.ok) throw new Error(identityMessage((await response.json()).error));
    return response;
  }
  function exportIssues() {
    const file = fileInput.current?.files?.[0];
    if (file)
      void run(async () => {
        const response = await requestWorkbook('export-issues', file, preview?.id);
        download(await response.blob(), '导入异常行清单.xlsx');
      });
  }
  async function applyMapping(commit: boolean) {
    if (!preview?.analysis || !mapping) return;
    await run(async () => {
      let current = preview;
      if (!commit || dirty) {
        current = await identityRequest(
          '/api/roster/map',
          {
            id: preview.id,
            mapping: { ...mapping, version: preview.mapping.version + 1 },
          },
          'STAFF',
        );
        accept(current);
      }
      if (!current.analysis) return;
      if (current.analysis.errors.length) {
        focusIssues();
        return;
      }
      setErrorsOnly(false);
      if (commit)
        accept(
          await identityRequest(
            '/api/roster/commit',
            {
              importBatchId: current.id,
              fingerprint: current.fingerprint,
              mappingVersion: current.mapping.version,
              rosterVersion: current.rosterVersion,
            },
            'STAFF',
          ),
        );
      else setMessage('复检通过，可以确认导入。');
    });
  }
  const analysis = preview?.analysis;
  const rows: { row: RosterRow; group?: string }[] = formatIssues
    ? formatIssues.rows.map((row) => ({ row }))
    : (analysis?.plan ?? []).map(({ row, group }) => ({
        row,
        group: mapping?.rowGroups[String(row.row)] ?? group,
      }));
  const groups = [...new Set(rows.flatMap(({ group }) => (group ? [group] : [])))];
  const classKeys = [
    ...new Set(
      analysis?.plan.map((plan) =>
        JSON.stringify([
          mapping?.rowGroups[String(plan.row.row)] ?? plan.group,
          plan.row.className,
        ]),
      ) ?? [],
    ),
  ];
  const errors = formatIssues?.errors ?? analysis?.errors ?? [];
  const dirty = !!(
    mapping &&
    preview &&
    JSON.stringify(mapping) !== JSON.stringify(preview.mapping)
  );
  return (
    <section className="identity-panel roster-wizard">
      <div className="org-section-heading">
        <h2>{teacher ? '教师三列' : '学校四列'} Excel 导入</h2>
        <FileSpreadsheet size={22} aria-hidden="true" />
      </div>
      <ol className="import-steps" aria-label="导入进度">
        {['模板与范围', '上传文件', '检查与映射', '执行导入', '结果与凭据'].map((label, index) => (
          <li
            key={label}
            aria-current={step === index ? 'step' : undefined}
            data-complete={step > index}
          >
            <span>{index + 1}</span>
            {label}
          </li>
        ))}
      </ol>
      <div className="roster-setup">
        <div className="roster-scope">
          <h3>1. 选择导入范围</h3>
          <OrganizationSelect
            key={schoolId}
            schoolId={schoolId}
            kind="offerings"
            name="offeringId"
            label="课程 / 学期"
            initial={initialOffering}
            disabled={busy || executing}
            onSelect={(id) => {
              clearPreflight();
              setOffering(id);
            }}
          />
          <div className="roster-template">
            <p>
              <strong>模板列：{columnNames.join('、')}</strong>
              <br />
              学号请使用文本格式，保留前导零。
            </p>
            <a className="button secondary" href="/api/roster/template" download>
              <Download size={16} aria-hidden="true" />
              下载 Excel 模板
            </a>
          </div>
          <details>
            <summary>列映射（使用非标准列顺序时）</summary>
            <label className="checkbox-label">
              <input
                type="checkbox"
                checked={customColumns}
                disabled={busy || executing}
                onChange={(e) => {
                  clearPreflight();
                  setCustomColumns(e.target.checked);
                }}
              />
              手动指定列位置
            </label>
            {customColumns &&
              columnNames.map((name, i) => (
                <label key={name}>
                  {name}所在列（A=1）
                  <input
                    type="number"
                    min={1}
                    max={8}
                    value={columns[name] ?? i + 1}
                    disabled={busy || executing}
                    onChange={(e) => {
                      clearPreflight();
                      setColumns((c) => ({ ...c, [name]: Number(e.target.value) }));
                    }}
                  />
                </label>
              ))}
            <p>第一行为列名，第二行开始读取数据。改变映射后重新上传预检。</p>
          </details>
        </div>
        <div className="roster-upload">
          <UploadCloud size={32} aria-hidden="true" />
          <h3>2. 上传学生名单</h3>
          <p>
            {offering
              ? '选择文件后自动预检，检查教师、班级和学生的匹配结果后再确认导入。'
              : '请先选择课程与学期，再上传该开课安排的名单。'}
          </p>
          <p>预检不会创建账号。教师和学生初始凭据在导入完成后分别领取。</p>
          <label>
            上传 XLSX（最多 5 MB、5000 行）
            <input
              type="file"
              aria-label="上传 XLSX（最多 5 MB、5000 行）"
              ref={fileInput}
              accept=".xlsx"
              disabled={busy || executing || !offering}
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                clearPreflight(false);
                await run(async () => {
                  const response = await requestWorkbook('preview', f);
                  const { data } = (await response.json()) as { data: Preview | FormatIssues };
                  if ('errors' in data) setFormatIssues(data);
                  else accept(data);
                });
              }}
            />
          </label>
        </div>
      </div>
      {executing && (
        <p role="status">导入已提交，文件、课程与映射已锁定。离开此页不会停止后台任务。</p>
      )}
      <p role="status">{message}</p>
      {preview?.status === 'PREVIEW' && preview.errorCode && !preview.analysis && (
        <p role="alert">当前导入范围已变更，无法继续确认。请检查学校和开课是否启用，再重新预检。</p>
      )}
      {analysis && mapping && (
        <fieldset className="roster-mappings" disabled={busy} aria-label="导入映射">
          <p>
            预计新增教师 {analysis.counts.newTeachers}、班级 {analysis.counts.newClasses}、 学生{' '}
            {analysis.counts.newStudents}，复用学生 {analysis.counts.reusedStudents}， 跳过重复行{' '}
            {analysis.counts.skipped}。
          </p>
          <RosterMappings
            groups={groups}
            classKeys={classKeys}
            teachers={analysis.teachers}
            classes={analysis.classes}
            matches={analysis.teacherMatches}
            mapping={mapping}
            onChange={setMapping}
            teacher={teacher}
          />
        </fieldset>
      )}
      {hasPreflight && (
        <section className="roster-preview" aria-label="预检明细" tabIndex={-1} ref={previewRegion}>
          <h3>预检明细</h3>
          {errors.length > 0 && (
            <p className="field-error" role="status">
              发现 {errors.length} 处异常。
              {formatIssues
                ? '请在 Excel 中修正后重新上传。'
                : '请核对下方标红单元格，再重新预检。'}
            </p>
          )}
          <RosterPreviewTable
            key={errorFocus}
            rows={rows}
            errors={errors}
            teacher={teacher}
            busy={busy}
            errorsOnly={errorsOnly}
            onFilter={setErrorsOnly}
            onExport={exportIssues}
            onGroupChange={
              analysis && mapping && !teacher
                ? (row, group) =>
                    setMapping({
                      ...mapping,
                      rowGroups: { ...mapping.rowGroups, [String(row)]: group },
                    })
                : undefined
            }
          />
        </section>
      )}
      {analysis && mapping && (
        <div className="roster-confirm-actions">
          {dirty && <p role="status">映射已修改，点击下方按钮将先保存并复检。</p>}
          <div className="row-actions">
            <button
              className="button secondary"
              disabled={busy}
              onClick={() => void applyMapping(false)}
            >
              仅重新预检
            </button>
            <button
              className="button primary"
              disabled={busy || (!dirty && !!errors.length)}
              onClick={() => void applyMapping(true)}
            >
              {busy ? '正在处理…' : dirty ? '保存映射并确认导入' : '确认执行导入'}
            </button>
          </div>
        </div>
      )}
      {preview?.result && (
        <>
          <p role="status">
            状态：{preview.status} · 已处理 {preview.result.completed}/{preview.result.total} 行。
            {preview.status === 'QUEUED' ? '等待 Worker 执行。' : ''}
          </p>
          {preview.errorCode && (
            <>
              <p role="alert">{preview.errorCode}；已完成的行不会重复建号，需修复冲突后恢复。</p>
              <button
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    accept(await identityRequest('/api/roster/retry', { id: preview.id }, 'STAFF')),
                  )
                }
              >
                修复后继续执行
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() =>
              download(
                new Blob(
                  [
                    JSON.stringify(
                      { batchId: preview.id, status: preview.status, result: preview.result },
                      null,
                      2,
                    ),
                  ],
                  { type: 'application/json' },
                ),
                '导入结果报告.json',
              )
            }
          >
            下载结果报告
          </button>
          {preview.result.credentialBatchId && (
            <CredentialDelivery schoolId={schoolId} batchId={preview.result.credentialBatchId} />
          )}
        </>
      )}
    </section>
  );
}
