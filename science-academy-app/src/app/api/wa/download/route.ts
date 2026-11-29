import { readFile } from "node:fs/promises";
import path from "node:path";
import JSZip from "jszip";
import { NextResponse, type NextRequest } from "next/server";
import { can, staffForApi } from "@/lib/auth";
import { gatewayKey } from "@/lib/wa";
import { logActivity } from "@/lib/activity";

const FILES = ["index.mjs", "package.json", "start.bat", "start.sh", "install-server.sh", "README.txt"];

/** Admin: the WhatsApp gateway as one zip, with this app's address and key already filled in. */
export async function GET(req: NextRequest) {
  const viewer = await staffForApi();
  if (!viewer || !can(viewer, "admin.access")) return NextResponse.json({ error: "Admin only" }, { status: 403 });
  const zip = new JSZip();
  const dir = path.join(process.cwd(), "whatsapp-gateway");
  for (const f of FILES) zip.file(`science-academy-whatsapp/${f}`, await readFile(path.join(dir, f)), f.endsWith(".sh") ? { unixPermissions: 0o755 } : {});
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin;
  const config = {
    appUrl,
    key: await gatewayKey(),
    dailyLimit: 250,
    minGapSeconds: 10,
    maxGapSeconds: 25,
    autoReply: "Namaste! Ye Science Academy ka updates number hai. Kisi sawaal ke liye Science Academy app mein Query use karein ya academy ko call karein.",
  };
  zip.file("science-academy-whatsapp/config.json", JSON.stringify(config, null, 2));
  const body = await zip.generateAsync({ type: "uint8array", platform: "UNIX" });
  await logActivity(viewer, "export.backup", { type: "whatsapp" }, { gateway_download: true });
  return new NextResponse(Buffer.from(body), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": 'attachment; filename="science-academy-whatsapp.zip"',
      "cache-control": "no-store",
    },
  });
}
