/** Masukan terminal untuk skrip: ketikan kata sandi tidak ditampilkan. */
import { createInterface } from 'node:readline';

/** Baris dari stdin bila input berupa pipe (bukan terminal). */
let pipedLines;

/** Baca satu baris dari stdin; di terminal, `hidden` menyembunyikan ketikan (untuk kata sandi). */
export const readLine = (question, hidden) =>
  new Promise((resolve) => {
    process.stdout.write(question);
    if (!process.stdin.isTTY) {
      pipedLines ??= createInterface({ input: process.stdin })[Symbol.asyncIterator]();
      pipedLines.next().then(({ value }) => resolve(value ?? ''));
      return;
    }
    let value = '';
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.setEncoding('utf8');
    const onData = (chunk) => {
      for (const char of chunk) {
        if (char === '\u0003') {
          process.stdout.write('\n');
          process.exit(130);
        }
        if (char === '\r' || char === '\n') {
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdin.off('data', onData);
          process.stdout.write('\n');
          resolve(value);
          return;
        }
        if (char === '\u007f' || char === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            if (!hidden) process.stdout.write('\b \b');
          }
          continue;
        }
        value += char;
        if (!hidden) process.stdout.write(char);
      }
    };
    process.stdin.on('data', onData);
  });

/** Tanya sampai jawabannya tidak kosong. */
export const ask = async (question, hidden = false) => {
  for (;;) {
    const answer = (await readLine(question, hidden)).trim();
    if (answer) {
      return answer;
    }
  }
};
