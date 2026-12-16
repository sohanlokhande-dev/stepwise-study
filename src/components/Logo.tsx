export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-xl font-extrabold text-primary ${className}`}>
      <img src="/favicon.svg" alt="" width={28} height={28} className="size-7 rounded-md" />
      Galti Guru
    </span>
  );
}
