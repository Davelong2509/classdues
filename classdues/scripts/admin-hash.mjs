import { hash } from 'bcryptjs';
import { Buffer } from 'node:buffer';

const email=process.argv[2]?.trim().toLowerCase();
if(!email||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){
  console.error('Usage: provide a password on stdin and the administrator email as the argument.');process.exit(1);
}
if(process.stdin.isTTY){console.error('Pipe the password from a hidden terminal prompt; never put the password in command arguments.');process.exit(1);}
let password='';
process.stdin.setEncoding('utf8');
for await(const chunk of process.stdin)password+=chunk;
password=password.replace(/\r?\n$/,'');
if(password.length<12||Buffer.byteLength(password)>72){console.error('Use a strong password of at least 12 characters and at most 72 UTF-8 bytes.');process.exit(1);}
const existing=process.env.CLASSDUES_ADMINS_B64?JSON.parse(Buffer.from(process.env.CLASSDUES_ADMINS_B64,'base64url').toString('utf8')):{};
existing[email]=await hash(password,12);
console.log('CLASSDUES_ADMINS_B64='+Buffer.from(JSON.stringify(existing)).toString('base64url'));
