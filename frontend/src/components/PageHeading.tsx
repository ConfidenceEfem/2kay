import type { ReactNode } from "react";

// The title block at the top of every signed-in page
export default function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div>
      <h1 className="text-[2.4rem] font-extrabold leading-[1.03] tracking-tight sm:text-5xl">{title}</h1>
      {children && <p className="mt-3 max-w-2xl text-lg text-bottle-soft">{children}</p>}
    </div>
  );
}