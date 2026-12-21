import { ButtonLink } from "../components/Button";

export default function NotFound() {
  return (
    <section className="mx-auto max-w-xl px-5 pb-10 pt-10 text-center sm:px-6 sm:pt-20">
      <p className="font-display text-[6rem] font-extrabold leading-none tracking-tight text-pay sm:text-[10rem]">404</p>
      <h1 className="mt-5 text-[1.9rem] font-extrabold leading-tight tracking-tight sm:text-4xl">This page doesn't exist</h1>
      <p className="mt-3 text-lg text-bottle-soft">The link may be broken, or the page may have moved.</p>
      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <ButtonLink to="/" size="lg">Back to home</ButtonLink>
        <ButtonLink to="/send" variant="outline" size="lg">Send a gift</ButtonLink>
      </div>
    </section>
  );
}