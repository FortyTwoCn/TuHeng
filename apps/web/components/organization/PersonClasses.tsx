'use client';
import { useState } from 'react';
import type { Person } from '../identity/organization-types';
import { OrganizationSelect } from '../identity/OrganizationSelect';
import { useConfirmation } from '@tuheng/ui';
import { useOrganizationCommands } from './command-context';
export function PersonClasses({ person }: { person: Person }) {
  const student = person.kind === 'STUDENT',
    relations = (student ? person.enrollments : person.grants) ?? [];
  const { schoolId, busy, command } = useOrganizationCommands(),
    confirm = useConfirmation();
  const [transfer, setTransfer] = useState(''),
    [revision, setRevision] = useState(0);
  function picker(from?: string) {
    return (
      <form
        data-draft-owner
        className="identity-dialog-form"
        key={(from ?? 'add') + revision}
        onSubmit={async (e) => {
          e.preventDefault();
          const target = new FormData(e.currentTarget).get('classId');
          const res = from
            ? await command('transfer-student', {
                classId: from,
                targetClassId: target,
                studentId: person.id,
              })
            : student
              ? await command('membership', { classId: target, studentId: person.id, joined: true })
              : await command('update-class', { classId: target, teacherId: person.id });
          if (res) {
            setTransfer('');
            setRevision((v) => v + 1);
          }
        }}
      >
        <OrganizationSelect
          schoolId={schoolId}
          kind="classes"
          name="classId"
          label={from ? '目标班级' : student ? '加入班级' : '分配联合授课班级'}
          required
          exclude={relations.map((r) => r.classId)}
        />
        <button className="button primary" disabled={busy || !person.active}>
          {from ? '确认转班' : student ? '+ 加入班级' : '+ 分配联合授课班级'}
        </button>
      </form>
    );
  }
  return (
    <section className="detail-section">
      <h3>{student ? '当前班级' : '负责的教学班'}</h3>
      {relations.length === 0 && <p>暂无班级</p>}
      {relations.map(({ classId, teachingClass: c }) => {
        const open = !c.archived && !c.offering.archived && !c.offering.course.archived;
        return (
          <article className="org-relation" key={classId}>
            <strong>{c.name}</strong>
            <small>
              {c.offering.course.title} · {c.offering.term}
            </small>
            <div className="row-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy || !open || (!student && c._count.grants < 2)}
                onClick={async () => {
                  if (
                    await confirm(
                      student
                        ? '将' + person.name + '移出' + c.name + '，保留账号、其他班级及历史作业。'
                        : '解除' +
                            person.name +
                            '在' +
                            c.name +
                            '的授课关系。已发布的复核名单保留。',
                    )
                  ) {
                    if (student)
                      await command('membership', { classId, studentId: person.id, joined: false });
                    else await command('update-class', { classId, removeTeacherId: person.id });
                  }
                }}
              >
                {student ? '移出' : '移出联合授课'}
              </button>
              {student && (
                <button
                  type="button"
                  className="button secondary"
                  disabled={busy || !open || !person.active}
                  onClick={() => setTransfer(transfer === classId ? '' : classId)}
                >
                  转班
                </button>
              )}
            </div>
            {transfer === classId && picker(classId)}
          </article>
        );
      })}
      {picker()}
    </section>
  );
}
