/** A count in even-width digits. When it changes while the page is open, the new number rolls in. */
export function Count({ value, className = '' }: { value: number; className?: string }) {
  return (
    <span key={value} className={`num count-in ${className}`}>
      {value}
    </span>
  );
}
