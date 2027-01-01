interface ToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  title?: string;
  ariaLabel?: string;
}

export function ToggleSwitch({ checked, onChange, title, ariaLabel }: ToggleSwitchProps) {
  return (
    <button
      type="button"
      className={`hw-toggle ${checked ? "is-on" : ""}`}
      aria-pressed={checked}
      aria-label={ariaLabel || title || "Alternar cena"}
      title={title}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
    >
      <span className="hw-toggle-thumb knurled-thumb" />
    </button>
  );
}
