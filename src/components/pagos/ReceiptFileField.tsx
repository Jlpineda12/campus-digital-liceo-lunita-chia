"use client";

import { FileCheck2, Upload } from "lucide-react";
import { useState } from "react";

const MAX_BYTES = 5 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

function sizeLabel(bytes: number): string {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Campo para adjuntar el comprobante de pago (siempre una imagen: captura o foto). Sustituye el control nativo
 * («Choose File / No file chosen» según el idioma del navegador) por una zona
 * en español que muestra el archivo elegido y avisa si pesa más de 5 MB.
 * El `<input type="file">` sigue siendo el real (accesible con teclado y lector
 * de pantalla); solo se oculta visualmente.
 */
export function ReceiptFileField({
  id,
  name = "receipt",
  label,
  required = false,
  optionalNote,
}: {
  id: string;
  name?: string;
  label: string;
  required?: boolean;
  optionalNote?: string;
}) {
  const [file, setFile] = useState<{ name: string; size: number; notImage: boolean } | null>(null);
  const tooBig = file !== null && file.size > MAX_BYTES;
  const invalid = tooBig || Boolean(file?.notImage);

  return (
    <div className="grid gap-1">
      <span className="text-xs font-bold text-muted" id={`${id}-label`}>
        {label}
        {optionalNote && <span className="font-semibold"> {optionalNote}</span>}
      </span>
      <label
        htmlFor={id}
        className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-control border-2 border-dashed px-3 py-2.5 transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-cobalt ${
          invalid
            ? "border-red-solid/50 bg-red-l/40"
            : file
              ? "border-green-solid/45 bg-green-l/35"
              : "border-line-2 bg-white hover:border-cobalt hover:bg-cloud/60"
        }`}
      >
        <span
          className={`grid size-9 shrink-0 place-items-center rounded-full ${file && !invalid ? "bg-green-solid text-white" : "bg-cloud text-cobalt"}`}
          aria-hidden
        >
          {file && !invalid ? <FileCheck2 className="size-4" /> : <Upload className="size-4" />}
        </span>
        <span className="grid min-w-0 flex-1 text-sm">
          {file ? (
            <>
              <span className="truncate font-bold text-navy">{file.name}</span>
              <span className={`text-xs ${invalid ? "font-bold text-red-solid" : "text-muted"}`}>
                {file.notImage
                  ? "No es una imagen. Sube una captura o foto (JPG, PNG o WebP)."
                  : tooBig
                    ? `Pesa ${sizeLabel(file.size)}: el máximo es 5 MB. Elige otro.`
                    : `${sizeLabel(file.size)} · Toca para cambiarlo`}
              </span>
            </>
          ) : (
            <>
              <span className="font-bold text-navy">Elegir imagen del comprobante</span>
              <span className="text-xs text-muted">Captura de pantalla o foto (JPG, PNG o WebP) · máx. 5 MB</span>
            </>
          )}
        </span>
        <input
          id={id}
          name={name}
          type="file"
          required={required}
          accept="image/png,image/jpeg,image/webp"
          aria-labelledby={`${id}-label`}
          aria-invalid={invalid || undefined}
          onChange={(e) => {
            const f = e.currentTarget.files?.[0];
            const notImage = f !== undefined && !IMAGE_TYPES.includes(f.type);
            e.currentTarget.setCustomValidity(
              notImage
                ? "El comprobante debe ser una imagen (JPG, PNG o WebP)."
                : f && f.size > MAX_BYTES
                  ? "El comprobante pesa más de 5 MB."
                  : "",
            );
            setFile(f ? { name: f.name, size: f.size, notImage } : null);
          }}
          className="sr-only"
        />
      </label>
    </div>
  );
}
