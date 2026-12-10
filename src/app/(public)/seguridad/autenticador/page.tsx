import { redirect } from "next/navigation";

/** La app autenticadora pasó a ser una opción avanzada dentro de «Seguridad de tu cuenta». */
export default function AutenticadorPage() {
  redirect("/seguridad#app-autenticadora");
}
