/** A person's profile picture, or their initials when they haven't added one. */
export default function Avatar({ name, src, className = "" }: { name: string; src?: string | null; className?: string }) {
  const initials = name.split(/\s+/).map((w) => w[0]).join("").slice(0, 2).toUpperCase();
  return (
    <span className={`relative grid place-items-center overflow-hidden rounded-full shrink-0 ${className}`}>
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="absolute inset-0 h-full w-full object-cover" />
      ) : initials}
    </span>
  );
}
