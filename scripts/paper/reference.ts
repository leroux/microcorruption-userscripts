/** The one-page MSP430 cheat sheet, the same for every level. e2e/paper.ts checks the opcodes against real listings. */
import { escapeHtml } from "./pages";

/** [first hex digit of the instruction word, mnemonic, effect, flags] */
export const TWO_OPERAND: [string, string, string, string][] = [
  ["4", "mov", "dst = src", "-"],
  ["5", "add", "dst += src", "NZCV"],
  ["6", "addc", "dst += src + C", "NZCV"],
  ["7", "subc", "dst += ~src + C", "NZCV"],
  ["8", "sub", "dst -= src", "NZCV"],
  ["9", "cmp", "dst - src, flags only", "NZCV"],
  ["a", "dadd", "dst += src + C, in decimal", "NZC"],
  ["b", "bit", "dst & src, flags only", "NZ, C=!Z, V=0"],
  ["c", "bic", "dst &= ~src", "-"],
  ["d", "bis", "dst |= src", "-"],
  ["e", "xor", "dst ^= src", "NZ, C=!Z, V"],
  ["f", "and", "dst &= src", "NZ, C=!Z, V=0"],
];

/** [instruction word with operand bits clear, mnemonic, effect, flags] */
export const ONE_OPERAND: [string, string, string, string][] = [
  ["1000", "rrc", "rotate right through C", "NZC"],
  ["1080", "swpb", "swap the two bytes", "-"],
  ["1100", "rra", "shift right, keep the sign", "NZC, V=0"],
  ["1180", "sxt", "sign-extend low byte", "NZ, C=!Z, V=0"],
  ["1200", "push", "sp -= 2, then @sp = src", "-"],
  ["1280", "call", "push next address, pc = src", "-"],
  ["1300", "reti", "pop sr, pop pc", "all"],
];

/** [instruction word with offset 0, mnemonics, taken when, meaning after "cmp src, dst"] */
export const JUMPS: [string, string[], string, string][] = [
  ["2000", ["jnz", "jne"], "Z = 0", "dst != src"],
  ["2400", ["jz", "jeq"], "Z = 1", "dst == src"],
  ["2800", ["jnc", "jlo"], "C = 0", "dst < src, unsigned"],
  ["2c00", ["jc", "jhs"], "C = 1", "dst >= src, unsigned"],
  ["3000", ["jn"], "N = 1", "result negative"],
  ["3400", ["jge"], "N = V", "dst >= src, signed"],
  ["3800", ["jl"], "N != V", "dst < src, signed"],
  ["3c00", ["jmp"], "always", ""],
];

/** Shorthand the disassembler prints, and the instruction it stands for. */
export const SHORTHAND: [string, string][] = [
  ["ret", "mov @sp+, pc"],
  ["pop dst", "mov @sp+, dst"],
  ["br src", "mov src, pc"],
  ["clr dst", "mov #0, dst"],
  ["tst dst", "cmp #0, dst"],
  ["inc / incd", "add #1 / #2, dst"],
  ["dec / decd", "sub #1 / #2, dst"],
  ["inv dst", "xor #-1, dst"],
  ["rla / rlc", "add / addc dst, dst"],
  ["adc / sbc", "addc / subc #0, dst"],
  ["clrc / setc", "bic / bis #1, sr"],
  ["nop", "mov #0, cg"],
];

/** From the Lockitall LockIT Pro User Guide, section 4.3. */
const INTERRUPTS: [string, string, string][] = [
  ["00", "putchar", "character"],
  ["01", "getchar", "none"],
  ["02", "gets", "address, max bytes"],
  ["10", "turn on DEP", "none"],
  ["11", "set page", "page, 1 writable / 0 executable"],
  ["20", "rand", "none"],
  ["7d", "HSM-1 test", "password, flag address"],
  ["7e", "HSM-2 unlock", "password"],
  ["7f", "unlock door", "none"],
];

const table = (head: string[], rows: string[][]) =>
  `<table><tr>${head.map((h) => `<th>${h}</th>`).join("")}</tr>${rows.map((r) => `<tr>${r.map((c) => `<td>${escapeHtml(c)}</td>`).join("")}</tr>`).join("")}</table>`;
const box = (title: string, body: string) => `<div class="box"><h2>${title}</h2>${body}</div>`;
const c = (s: string) => `<code>${escapeHtml(s)}</code>`;

function ascii(): string {
  const cell = (n: number) => (n === 0x20 ? "sp" : n === 0x7f ? "del" : String.fromCharCode(n));
  const digits = [..."0123456789abcdef"];
  return table(
    ["", ...digits],
    [2, 3, 4, 5, 6, 7].map((hi) => [`${hi}_`, ...digits.map((_, lo) => cell(hi * 16 + lo))]),
  );
}

export function referenceHtml(): string {
  const left = [
    box("Two operands: <code>op src, dst</code>", table(["op", "", "effect", "flags"], TWO_OPERAND.map(([o, m, e, f]) => [`${o}...`, m, e, f]))),
    box("One operand", table(["op", "", "effect", "flags"], ONE_OPERAND)),
    box("Jumps", table(["op", "", "taken when", "after cmp src, dst"], JUMPS.map(([o, m, t, a]) => [o, m.join(" "), t, a]))),
    box("Shorthand", table(["", "stands for"], SHORTHAND)),
  ];
  const right = [
    box(
      "Registers",
      table(["", ""], [
        ["r0 pc", "next instruction"],
        ["r1 sp", "top of stack; the stack grows down"],
        ["r2 sr", "flags"],
        ["r3 cg", "always reads as a constant"],
        ["r15, r14, r13, r12", "arguments 1 to 4; r15 also returns"],
        ["r4-r11", "a function must restore these"],
      ]),
    ),
    box("Flags in sr", table(["V", "OFF", "GIE", "N", "Z", "C"], [["0100", "0010", "0008", "0004", "0002", "0001"]]) + `<p>After ${c("cmp")} or ${c("sub")}, C = 1 means no borrow. OFF stops the CPU.</p>`),
    box(
      "Operands",
      table(["", "means", "As / Ad"], [
        ["r5", "the register", "0"],
        ["0x4(r5)", "memory at r5 + 4", "1, extra word"],
        ["&0x2400", "memory at 2400", "1 on r2, extra word"],
        ["@r5", "memory at r5 (src only)", "2"],
        ["@r5+", "same, then r5 += 2 (.b: 1)", "3"],
        ["#0x4400", "the constant 4400", "3 on pc, extra word"],
      ]) + `<p>Constants with no extra word: r3 with As 0, 1, 2, 3 = 0, 1, 2, -1; r2 with As 2, 3 = 4, 8.</p>`,
    ),
    box(
      "Encoding (bits, high to low)",
      `<pre>two    op:4  src:4  Ad:1 B:1 As:2  dst:4
one    op:9            B:1 As:2  reg:4
jump   001  cond:3  offset:10 (signed)</pre>
<p>In ${c("one")}, op is the top 9 bits of the word in the table. B = 1 means ${c(".b")}. Extra words follow, src first.
Jump target = address + 2 + 2 &times; offset. The listing's ${c("$+0x10")} counts from the jump's own address.</p>`,
    ),
    box(
      "Bytes and words",
      `<p>Low byte first: bytes ${c("3140")} are the word ${c("4031")}. Word accesses need an even address.
${c(".b")} into a register clears its high byte. ${c("push")} and ${c("pop")} always move sp by 2.</p>`,
    ),
    box(
      "Interrupts: <code>call #0x10</code>",
      `<p>The number is in the high byte of sr, with its top bit set (${c("8200")} is 02). The levels' code then has on the stack, from the top: return address, saved sr, one more address, the number, and the arguments in order.</p>` +
        table(["", "", "arguments"], INTERRUPTS),
    ),
  ];
  return `<!doctype html><html lang="en"><meta charset="utf-8"><title>MSP430 reference</title><style>
@page { size: letter; margin: 0 }
* { box-sizing: border-box }
body { margin: 0; color: #000; font: 7.6pt/9.6pt Helvetica, Arial, sans-serif }
section { width: 612pt; height: 792pt; padding: 26pt; overflow: hidden }
h1 { font-size: 10pt; line-height: 12pt; margin: 0 0 6pt }
h2 { font-size: 8.4pt; line-height: 11pt; margin: 0 0 2pt; border-bottom: .5pt solid #000 }
main { display: flex; gap: 16pt }
.col { width: 272pt; flex: none }
.box { margin-bottom: 9pt }
p { margin: 2pt 0 }
table { border-collapse: collapse; width: 100% }
th { text-align: left; font-weight: normal; color: #555; padding: 0 5pt 0 0 }
td { padding: 0 5pt 0 0; border-top: .3pt solid #bbb }
td:first-child, td:nth-child(2), code, pre { font-family: ${"Menlo, 'DejaVu Sans Mono', monospace"}; font-size: 7pt }
pre { margin: 2pt 0 }
.ascii td, .ascii th { font-family: Menlo, "DejaVu Sans Mono", monospace; font-size: 7pt }
</style><section><h1>MSP430 reference</h1><main><div class="col">${left.join("")}</div><div class="col">${right.join("")}</div></main>
<div class="box ascii"><h2>ASCII</h2>${ascii()}</div></section></html>`;
}
