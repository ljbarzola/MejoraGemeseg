import * as net from 'net';

/**
 * Servidor SMTP falso para pruebas locales (sin dependencias): acepta AUTH PLAIN/LOGIN con un usuario y contraseña dados,
 * guarda cada correo recibido en `correos` (texto MIME crudo) y nunca envía nada fuera de esta máquina.
 */
export interface SmtpFalso {
  port: number;
  correos: { from: string; to: string[]; data: string }[];
  cerrar: () => Promise<void>;
}

export function levantarSmtpFalso(usuario: string, clave: string, puerto = 0, alRecibir?: (c: SmtpFalso["correos"][number]) => void): Promise<SmtpFalso> {
  const correos: SmtpFalso['correos'] = [];
  const sockets = new Set<net.Socket>();
  const servidor = net.createServer((sock) => {
    sockets.add(sock);
    sock.on('close', () => sockets.delete(sock));
    sock.on('error', () => undefined);
    let buffer = '';
    let enDatos = false;
    let datos = '';
    let from = '';
    let to: string[] = [];
    let estadoLogin: 'usuario' | 'clave' | null = null;
    let usuarioLogin = '';
    const resp = (t: string) => sock.write(`${t}\r\n`);
    const dec = (b64: string) => Buffer.from(b64, 'base64').toString('utf8');
    const autenticar = (u: string, p: string) => (u === usuario && p === clave ? resp('235 2.7.0 Authentication successful') : resp('535 5.7.8 Authentication credentials invalid'));
    resp('220 smtp-falso ESMTP');
    sock.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      for (;;) {
        if (enDatos) {
          const fin = buffer.indexOf('\r\n.\r\n');
          if (fin < 0) return;
          datos += buffer.slice(0, fin);
          buffer = buffer.slice(fin + 5);
          enDatos = false;
          correos.push({ from, to, data: datos });
          alRecibir?.({ from, to, data: datos });
          datos = '';
          resp('250 2.0.0 queued');
          continue;
        }
        const i = buffer.indexOf('\r\n');
        if (i < 0) return;
        const linea = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        if (estadoLogin === 'usuario') { usuarioLogin = dec(linea); estadoLogin = 'clave'; resp('334 UGFzc3dvcmQ6'); continue; }
        if (estadoLogin === 'clave') { estadoLogin = null; autenticar(usuarioLogin, dec(linea)); continue; }
        const cmd = linea.toUpperCase();
        if (cmd.startsWith('EHLO') || cmd.startsWith('HELO')) { sock.write('250-smtp-falso\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n'); }
        else if (cmd.startsWith('AUTH PLAIN')) { const [, u, p] = dec(linea.split(' ')[2] ?? '').split('\0'); autenticar(u, p); }
        else if (cmd.startsWith('AUTH LOGIN')) { estadoLogin = 'usuario'; resp('334 VXNlcm5hbWU6'); }
        else if (cmd.startsWith('MAIL FROM')) { from = /<([^>]*)>/.exec(linea)?.[1] ?? ''; to = []; resp('250 ok'); }
        else if (cmd.startsWith('RCPT TO')) { to.push(/<([^>]*)>/.exec(linea)?.[1] ?? ''); resp('250 ok'); }
        else if (cmd === 'DATA') { enDatos = true; resp('354 end with <CRLF>.<CRLF>'); }
        else if (cmd === 'QUIT') { resp('221 bye'); sock.end(); }
        else if (cmd === 'NOOP' || cmd === 'RSET') resp('250 ok');
        else resp('502 no implementado');
      }
    });
  });
  return new Promise((resolve) => {
    servidor.listen(puerto, '127.0.0.1', () => {
      resolve({
        port: (servidor.address() as net.AddressInfo).port,
        correos,
        cerrar: () => new Promise<void>((r) => { sockets.forEach((s) => s.destroy()); servidor.close(() => r()); }),
      });
    });
  });
}

// Para levantarlo a mano en pruebas de pantalla: node -r ts-node/register smtp-falso.ts <usuario> <clave> <puerto>
if (require.main === module) {
  const [usuario = 'ventas@gemeseg.com', clave = 'secreto', puerto = '2525'] = process.argv.slice(2);
  levantarSmtpFalso(usuario, clave, Number(puerto), (c) => console.log(`CORREO from=${c.from} to=${c.to.join(",")}\n${c.data.slice(0, 1500)}\n----`)).then((s) => console.log(`SMTP falso en 127.0.0.1:${s.port} (usuario ${usuario})`));
}
