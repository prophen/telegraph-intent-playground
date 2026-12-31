import { useId, useState } from "react";
export function Tabs<T extends string>({
  name,
  options,
  current,
  choose,
  children,
}: {
  name: string;
  options: readonly T[];
  current: T;
  choose: (s: T) => void;
  children: React.ReactNode;
}) {
  const id = useId();
  const [focus, set] = useState<T>();
  return (
    <>
      <div
        className="tabs"
        role="tablist"
        aria-label={name}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) set(undefined);
        }}
      >
        {options.map((t, i) => (
          <button
            key={t}
            id={id + i}
            role="tab"
            aria-controls={id}
            aria-selected={t === current}
            tabIndex={(focus ?? current) === t ? 0 : -1}
            onClick={() => choose(t)}
            onKeyDown={(e) => {
              const next: Record<string, number> = {
                ArrowLeft: i - 1,
                ArrowRight: i + 1,
                Home: 0,
                End: options.length - 1,
              };
              if (Object.hasOwn(next, e.key)) {
                e.preventDefault();
                const j = (next[e.key] + options.length) % options.length;
                set(options[j]);
                document.getElementById(id + j)?.focus();
              }
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <div
        role="tabpanel"
        tabIndex={0}
        id={id}
        aria-labelledby={id + options.indexOf(current)}
      >
        {children}
      </div>
    </>
  );
}
