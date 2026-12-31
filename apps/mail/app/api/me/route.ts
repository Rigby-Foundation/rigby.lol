import { NextResponse } from "next/server";
import { readAppSessionCookie } from "@rigby/auth/oidc";
import {
  ALIAS_DOMAIN,
  getMailboxByOwner,
  getSessionSecret,
  verifySession,
} from "@/lib/mail-store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const email = verifySession(req);
  const rigbyUser = readAppSessionCookie(req, "rigby_mail_user", getSessionSecret());
  const mailbox = rigbyUser ? getMailboxByOwner(rigbyUser.sub) : null;

  return NextResponse.json(
    {
      authenticated: Boolean(email || rigbyUser),
      email,
      domain: ALIAS_DOMAIN,
      rigbyUser: rigbyUser || null,
      mailbox: mailbox
        ? {
            id: mailbox.id,
            localPart: mailbox.local_part,
            address: mailbox.address,
            displayName: mailbox.display_name,
            publicKeySpki: mailbox.public_key_spki,
            encryptedPrivateKey: mailbox.encrypted_private_key,
            keySalt: mailbox.key_salt,
            keyIv: mailbox.key_iv,
            recoveryEncryptedPrivateKey: mailbox.recovery_encrypted_private_key,
            recoverySalt: mailbox.recovery_salt,
            recoveryIv: mailbox.recovery_iv,
            createdAt: mailbox.created_at,
          }
        : null,
    },
    { headers: { "Cache-Control": "no-store" } }
  );
}
