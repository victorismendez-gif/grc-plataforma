import Link from "next/link";

const TABS = [
  { href: "/continuidad", label: "Resumen" },
  { href: "/continuidad/bia", label: "Análisis de impacto (BIA)" },
  { href: "/continuidad/planes", label: "Planes de continuidad" },
  { href: "/continuidad/pruebas", label: "Pruebas" },
];

export default function ContinuitySubnav({ active }: { active: string }) {
  return (
    <div className="row no-print" style={{ marginBottom: 12 }}>
      {TABS.map((t) => (
        <Link key={t.href} href={t.href} className={t.href === active ? "btn" : "btn ghost"}>{t.label}</Link>
      ))}
    </div>
  );
}
