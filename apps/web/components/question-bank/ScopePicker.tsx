import type { QuestionVisibility } from '@tuheng/contracts';
import { scopes } from './model';
export function ScopePicker({
  value,
  onChange,
  schoolId,
  locked = false,
}: {
  value: QuestionVisibility;
  onChange: (v: QuestionVisibility) => void;
  schoolId?: string | null;
  locked?: boolean;
}) {
  return (
    <fieldset disabled={locked}>
      <legend>可见范围</legend>
      <div className="qb-modes">
        {(['PRIVATE', 'SCHOOL', 'PUBLIC'] as const)
          .filter((k) => k !== 'SCHOOL' || schoolId)
          .map((k) => (
            <label key={k}>
              <input
                type="radio"
                name="question-visibility"
                checked={value === k}
                onChange={() => onChange(k)}
              />
              <span>
                {scopes[k]}
                <small>
                  {{ PRIVATE: '仅自己可见', SCHOOL: '本校教师可用', PUBLIC: '全平台教师可用' }[k]}
                </small>
              </span>
            </label>
          ))}
      </div>
    </fieldset>
  );
}
