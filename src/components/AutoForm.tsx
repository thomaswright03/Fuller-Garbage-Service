"use client";

/** A GET filter form that applies the moment a dropdown changes (no button to press). */
export default function AutoForm({ className, children }: { className?: string; children: React.ReactNode }) {
  return <form className={className} onChange={(e) => e.currentTarget.requestSubmit()}>{children}</form>;
}
