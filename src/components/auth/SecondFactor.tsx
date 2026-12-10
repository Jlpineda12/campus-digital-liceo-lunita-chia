"use client";

import { browserSupportsWebAuthn, startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { Fingerprint, KeyRound, Laptop, Loader2, Mail, MailCheck, ShieldCheck, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useId, useState, useSyncExternalStore, useTransition } from "react";
import { pillButtonClass } from "@/components/ui/PillButton";
import {
  cancelLoginAction,
  confirmPasskeyOptionsAction,
  confirmPasskeyVerifyAction,
  confirmSendCodeAction,
  confirmVerifyCodeAction,
  forgetDevicesAction,
  loginPasskeyOptionsAction,
  loginPasskeyVerifyAction,
  loginSendCodeAction,
  loginVerifyCodeAction,
  passkeyRegisterOptionsAction,
  passkeyRegisterVerifyAction,
  removePasskeyAction,
  type FactorActionState,
} from "@/modules/core/auth/second-factor-actions";

const IDLE: FactorActionState = { status: "idle" };
const RESEND_SECONDS = 45;

/** ¿Este navegador sabe usar huella / Face ID / PIN? (solo se sabe en el cliente). */
const noSubscribe = () => () => {};
function usePasskeySupport(): boolean {
  return useSyncExternalStore(noSubscribe, () => browserSupportsWebAuthn(), () => false);
}

/** Cuenta regresiva para «Reenviar código». */
function useCountdown(): [number, () => void] {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, () => setLeft(RESEND_SECONDS)];
}

function Note({ state }: { state: { status: string; message?: string } | null }) {
  if (!state?.message) return null;
  const error = state.status === "error";
  return (
    <p
      role={error ? "alert" : "status"}
      className={`rounded-control px-3 py-2 text-sm font-bold ${error ? "bg-red-l text-red-solid" : "bg-green-l text-navy"}`}
    >
      {state.message}
    </p>
  );
}

interface FactorProps {
  hasPasskey: boolean;
  hasTotp: boolean;
  /** Correo enmascarado (`ca•••@…`) o `null`. */
  maskedEmail: string | null;
}

/**
 * Elegir cómo confirmar: huella / Face ID / PIN del equipo, código al correo o
 * (avanzado) la app autenticadora. Se usa al ingresar y antes de acciones delicadas.
 */
function FactorChooser({ mode, hasPasskey, hasTotp, maskedEmail, onConfirmed }: FactorProps & {
  mode: "login" | "confirmar";
  onConfirmed?: () => void;
}) {
  const id = useId();
  const supported = usePasskeySupport();
  const canPasskey = supported && hasPasskey;
  const [remember, setRemember] = useState(false);
  const [codeMode, setCodeMode] = useState<"none" | "email" | "app">("none");
  const [sendState, setSendState] = useState<FactorActionState | null>(null);
  const [sending, startSending] = useTransition();
  const [passkeyState, setPasskeyState] = useState<FactorActionState | null>(null);
  const [passkeyBusy, startPasskey] = useTransition();
  const [left, restart] = useCountdown();
  const [verify, verifyAction, verifying] = useActionState(
    mode === "login" ? loginVerifyCodeAction : confirmVerifyCodeAction,
    IDLE,
  );

  useEffect(() => {
    if (verify.status === "success") onConfirmed?.();
  }, [verify, onConfirmed]);

  const sendCode = () =>
    startSending(async () => {
      const res = await (mode === "login" ? loginSendCodeAction() : confirmSendCodeAction());
      setSendState(res);
      if (res.status === "sent") {
        setCodeMode("email");
        restart();
      }
    });

  const signWithPasskey = () =>
    startPasskey(async () => {
      setPasskeyState(null);
      const opts = await (mode === "login" ? loginPasskeyOptionsAction() : confirmPasskeyOptionsAction());
      if (!opts.ok) return setPasskeyState({ status: "error", message: opts.message });
      let response;
      try {
        response = await startAuthentication({ optionsJSON: opts.options });
      } catch {
        return setPasskeyState({
          status: "error",
          message: "Se canceló o el equipo no respondió. Inténtalo otra vez o usa el código al correo.",
        });
      }
      if (mode === "login") {
        const res = await loginPasskeyVerifyAction(response, remember);
        if (res?.message) setPasskeyState({ status: "error", message: res.message });
      } else {
        const res = await confirmPasskeyVerifyAction(response);
        setPasskeyState(res);
        if (res.status === "success") onConfirmed?.();
      }
    });

  if (!canPasskey && !maskedEmail && !hasTotp) {
    return (
      <p role="alert" className="rounded-control bg-orange-l px-4 py-3 text-sm font-bold text-navy">
        Tu cuenta no tiene correo registrado ni llaves de acceso. Pide a otra persona de administración que agregue tu
        correo.
      </p>
    );
  }

  return (
    <div className="grid gap-4">
      {canPasskey && (
        <div className="grid gap-2">
          <button type="button" onClick={signWithPasskey} disabled={passkeyBusy} className={pillButtonClass({ variant: "navy", block: true })}>
            {passkeyBusy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Fingerprint className="size-5" aria-hidden />}
            {mode === "login" ? "Entrar con huella, Face ID o PIN" : "Confirmar con huella, Face ID o PIN"}
          </button>
          <p className="text-center text-xs text-muted">Usa el mismo desbloqueo de este computador o celular.</p>
          <Note state={passkeyState} />
        </div>
      )}

      {canPasskey && maskedEmail && (
        <p className="flex items-center gap-3 text-xs font-bold tracking-wider text-muted uppercase" aria-hidden>
          <span className="h-px flex-1 bg-line" /> o <span className="h-px flex-1 bg-line" />
        </p>
      )}

      {maskedEmail && codeMode !== "email" && (
        <div className="grid gap-1.5">
          <button
            type="button"
            onClick={sendCode}
            disabled={sending}
            aria-describedby={`${id}-mail`}
            className={pillButtonClass({ variant: canPasskey ? "outline" : "navy", block: true })}
          >
            {sending ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Mail className="size-5" aria-hidden />}
            Enviarme un código al correo
          </button>
          <p id={`${id}-mail`} className="text-center text-xs break-all text-muted">
            Llega a {maskedEmail}
          </p>
        </div>
      )}
      {codeMode !== "email" && <Note state={sendState} />}

      {codeMode !== "none" && (
        <form action={verifyAction} className="grid gap-3 rounded-control border border-line bg-sky-l/40 p-4">
          {codeMode === "email" && sendState?.status === "sent" && (
            <p role="status" className="flex items-start gap-2 text-sm text-navy">
              <MailCheck className="mt-0.5 size-5 shrink-0 text-green-solid" aria-hidden />
              <span>{sendState.message} Si no lo ves, revisa la carpeta de spam.</span>
            </p>
          )}
          <label htmlFor={`${id}-code`} className="field-label">
            {codeMode === "email" ? "Código de 6 dígitos del correo" : "Código de tu app autenticadora o de recuperación"}
          </label>
          <input
            id={`${id}-code`}
            name="code"
            required
            autoFocus
            autoComplete="one-time-code"
            inputMode={codeMode === "email" ? "numeric" : "text"}
            maxLength={codeMode === "email" ? 6 : 9}
            placeholder={codeMode === "email" ? "000000" : "000000 o XXXX-XXXX"}
            aria-describedby={verify.message ? `${id}-err` : undefined}
            className="input min-h-14 max-w-64 text-center font-mono text-2xl font-black tracking-[0.3em] tabular"
          />
          {mode === "login" && <input type="hidden" name="remember" value={remember ? "on" : ""} />}
          {verify.message && (
            <p id={`${id}-err`} role={verify.status === "error" ? "alert" : "status"} className="text-sm font-bold text-red-solid">
              {verify.message}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={verifying} className={pillButtonClass({ variant: "navy" })}>
              {verifying ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ShieldCheck className="size-4" aria-hidden />}
              {mode === "login" ? "Verificar e ingresar" : "Confirmar"}
            </button>
            {codeMode === "email" && (
              <button
                type="button"
                onClick={sendCode}
                disabled={left > 0 || sending}
                className="text-sm font-bold text-cobalt underline-offset-2 hover:underline disabled:text-muted disabled:no-underline"
              >
                {left > 0 ? `Reenviar código en ${left} s` : "Reenviar código"}
              </button>
            )}
          </div>
          {codeMode === "email" && sendState?.status === "error" && <Note state={sendState} />}
        </form>
      )}

      {hasTotp && codeMode === "none" && (
        <button
          type="button"
          onClick={() => setCodeMode("app")}
          className="justify-self-start text-sm font-bold text-cobalt underline-offset-2 hover:underline"
        >
          Usar mi app autenticadora o un código de recuperación
        </button>
      )}

      {mode === "login" && (
        <label className="flex items-start gap-3 rounded-control border border-line bg-white p-3 text-sm text-ink-2">
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            className="mt-0.5 size-5 accent-navy"
          />
          <span>
            <strong className="text-navy">Recordar este equipo por 30 días.</strong> Solo si el equipo es tuyo, no en uno
            compartido o público.
          </span>
        </label>
      )}
    </div>
  );
}

/** Segundo paso del ingreso (página /login/verificacion). */
export function LoginSecondStep(props: FactorProps) {
  return (
    <div className="grid gap-5">
      <FactorChooser mode="login" {...props} />
      <form action={cancelLoginAction}>
        <button type="submit" className="text-sm font-bold text-muted underline-offset-2 hover:underline">
          Volver
        </button>
      </form>
    </div>
  );
}

/**
 * «Confirma que eres tú» antes de una acción delicada (cuentas de recaudo,
 * restablecer el acceso de otra persona, llaves). Vale 10 minutos.
 */
export function ConfirmIdentity({
  title = "Confirma que eres tú",
  description = "Por seguridad, antes de este cambio confirma tu identidad. Vale por 10 minutos.",
  ...props
}: FactorProps & { title?: string; description?: string }) {
  const router = useRouter();
  const id = useId();
  return (
    <section aria-labelledby={`${id}-t`} className="card grid gap-4 border-sky-solid/40 bg-sky-l/30">
      <header className="flex items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-icon bg-white text-sky-solid">
          <ShieldCheck className="size-6" aria-hidden />
        </span>
        <div>
          <h2 id={`${id}-t`} className="text-base font-extrabold text-navy">
            {title}
          </h2>
          <p className="text-sm text-ink-2">{description}</p>
        </div>
      </header>
      <FactorChooser mode="confirmar" {...props} onConfirmed={() => router.refresh()} />
    </section>
  );
}

/** Botón para registrar la huella / Face ID / PIN de este equipo como llave de acceso. */
export function AddPasskeyButton({ label = "Activar huella / Face ID en este equipo", onDone }: { label?: string; onDone?: () => void }) {
  const router = useRouter();
  const supported = usePasskeySupport();
  const [state, setState] = useState<FactorActionState | null>(null);
  const [busy, start] = useTransition();

  const add = () =>
    start(async () => {
      setState(null);
      const opts = await passkeyRegisterOptionsAction();
      if (!opts.ok) return setState({ status: "error", message: opts.message });
      let response;
      try {
        response = await startRegistration({ optionsJSON: opts.options });
      } catch (err) {
        const already = err instanceof Error && err.name === "InvalidStateError";
        return setState({
          status: "error",
          message: already
            ? "Este equipo ya tiene una llave registrada para tu cuenta."
            : "Se canceló o el equipo no tiene huella, Face ID o PIN configurado.",
        });
      }
      const res = await passkeyRegisterVerifyAction(response);
      setState(res);
      if (res.status === "success") {
        router.refresh();
        onDone?.();
      }
    });

  if (!supported) {
    return (
      <p className="rounded-control bg-orange-l px-3 py-2 text-sm text-navy">
        Este navegador no permite llaves de acceso. Abre el Campus en Chrome, Safari o Edge actualizados.
      </p>
    );
  }
  return (
    <div className="grid gap-2">
      <button type="button" onClick={add} disabled={busy} className={pillButtonClass({ variant: "navy" })}>
        {busy ? <Loader2 className="size-5 animate-spin" aria-hidden /> : <Fingerprint className="size-5" aria-hidden />}
        {label}
      </button>
      <Note state={state} />
    </div>
  );
}

const dateFmt = new Intl.DateTimeFormat("es-CO", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Bogota" });

/** Lista de llaves con «Quitar». */
export function PasskeyList({ passkeys }: { passkeys: { id: string; label: string; createdAt: string; lastUsedAt: string | null }[] }) {
  const [state, action, pending] = useActionState(removePasskeyAction, IDLE);
  if (passkeys.length === 0) return <p className="text-sm text-muted">Aún no tienes llaves de acceso.</p>;
  return (
    <div className="grid gap-2">
      <ul className="grid gap-2">
        {passkeys.map((k) => (
          <li key={k.id} className="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-white p-3">
            <span className="flex items-center gap-3">
              <KeyRound className="size-5 text-cobalt" aria-hidden />
              <span>
                <span className="block text-sm font-extrabold text-navy">{k.label}</span>
                <span className="block text-xs text-muted">
                  Agregada el {dateFmt.format(new Date(k.createdAt))}
                  {k.lastUsedAt ? ` · último uso ${dateFmt.format(new Date(k.lastUsedAt))}` : " · sin usar"}
                </span>
              </span>
            </span>
            <form action={action}>
              <input type="hidden" name="passkeyId" value={k.id} />
              <button type="submit" disabled={pending} className={pillButtonClass({ variant: "outline", size: "sm" })}>
                <Trash2 className="size-4" aria-hidden /> Quitar
              </button>
            </form>
          </li>
        ))}
      </ul>
      <Note state={state.status === "idle" ? null : state} />
    </div>
  );
}

/** Equipos recordados (30 días) con «Olvidar todos». */
export function TrustedDevicesPanel({ devices }: { devices: { label: string; createdAt: string }[] }) {
  const router = useRouter();
  const [state, setState] = useState<FactorActionState | null>(null);
  const [busy, start] = useTransition();
  return (
    <div className="grid gap-2">
      {devices.length === 0 ? (
        <p className="text-sm text-muted">Ningún equipo recordado: te pedimos el segundo paso cada vez.</p>
      ) : (
        <ul className="grid gap-1.5">
          {devices.map((d, i) => (
            <li key={i} className="flex items-center gap-2 text-sm text-navy">
              <Laptop className="size-4 text-cobalt" aria-hidden /> {d.label}
              <span className="text-xs text-muted">· desde el {dateFmt.format(new Date(d.createdAt))}</span>
            </li>
          ))}
        </ul>
      )}
      {devices.length > 0 && (
        <div>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              start(async () => {
                setState(await forgetDevicesAction());
                router.refresh();
              })
            }
            className={pillButtonClass({ variant: "outline", size: "sm" })}
          >
            Olvidar todos los equipos
          </button>
        </div>
      )}
      <Note state={state} />
    </div>
  );
}
