let Memory = new Uint8Array(4096);
let I = 0;                          
let V = new Uint8Array(16);
let pc = 0x200;                     

const font = {
  0x0: [0xF0, 0x90, 0x90, 0x90, 0xF0],
  0x1: [0x20, 0x60, 0x20, 0x20, 0x70],
  0x2: [0xF0, 0x10, 0xF0, 0x80, 0xF0],
  0x3: [0xF0, 0x10, 0xF0, 0x10, 0xF0],
  0x4: [0x90, 0x90, 0xF0, 0x10, 0x10],
  0x5: [0xF0, 0x80, 0xF0, 0x10, 0xF0],
  0x6: [0xF0, 0x80, 0xF0, 0x90, 0xF0],
  0x7: [0xF0, 0x10, 0x20, 0x40, 0x40],
  0x8: [0xF0, 0x90, 0xF0, 0x90, 0xF0],
  0x9: [0xF0, 0x90, 0xF0, 0x10, 0xF0],
  0xA: [0xF0, 0x90, 0xF0, 0x90, 0x90],
  0xB: [0xE0, 0x90, 0xE0, 0x90, 0xE0],
  0xC: [0xF0, 0x80, 0x80, 0x80, 0xF0],
  0xD: [0xE0, 0x90, 0x90, 0x90, 0xE0],
  0xE: [0xF0, 0x80, 0xF0, 0x80, 0xF0],
  0xF: [0xF0, 0x80, 0xF0, 0x80, 0x80],
};

const FONT_START = 0x50;
for (let digit = 0; digit <= 0xF; digit++) {
  for (let row = 0; row < 5; row++) {
    Memory[FONT_START + digit * 5 + row] = font[digit][row];
  }
}

let display = Array.from({ length: 32 }, () => new Array(64).fill(0));

let stack = [];
let dt = new Uint8Array(1);
let st = new Uint8Array(1);

const keypad = [
  [0x1, 0x2, 0x3, 0xC],
  [0x4, 0x5, 0x6, 0xD],
  [0x7, 0x8, 0x9, 0xE],
  [0xA, 0x0, 0xB, 0xF],
];

const keyState = new Array(16).fill(false);

const Fetch = () => {
  const opcode = (Memory[pc] << 8) | Memory[pc + 1];
  pc += 2;
  return opcode;
};

// --- Decode & Execute ---
const Decode = (opcode) => {
  const x   = (opcode & 0x0F00) >> 8;
  const y   = (opcode & 0x00F0) >> 4;
  const nnn =  opcode & 0x0FFF;
  const nn  =  opcode & 0x00FF;
  const n   =  opcode & 0x000F;

  // FIX #2: switch on top nibble; use nested switches for disambiguation
  switch (opcode & 0xF000) {

    // --- 0x0___ ---
    case 0x0000:
      if (opcode === 0x00E0) {
        // FIX #3/4: clear 2D display
        display = Array.from({ length: 32 }, () => new Array(64).fill(0));
      } else if (opcode === 0x00EE) {
        // FIX #3: 00EE return was missing entirely
        pc = stack.pop();
      }
      break;

    // --- 0x1nnn: JP nnn ---
    case 0x1000:
      pc = nnn;
      break;

    // --- 0x2nnn: CALL nnn ---
    case 0x2000:
      stack.push(pc);
      pc = nnn;
      break;

    // --- 0x3xnn: SE Vx, nn ---
    case 0x3000:
      if (V[x] === nn) pc += 2;
      break;

    // --- 0x4xnn: SNE Vx, nn ---
    case 0x4000:
      if (V[x] !== nn) pc += 2;
      break;

    // --- 0x5xy0: SE Vx, Vy ---
    case 0x5000:
      if (V[x] === V[y]) pc += 2;
      break;

    // --- 0x6xnn: LD Vx, nn ---
    case 0x6000:
      V[x] = nn;
      break;

    // --- 0x7xnn: ADD Vx, nn ---
    case 0x7000:
      V[x] = (V[x] + nn) & 0xFF;
      break;

    // --- 0x8xy_: ALU ops ---
    case 0x8000:
      switch (n) {
        case 0x0: // FIX #6: was missing colon
          V[x] = V[y];
          break;
        case 0x1:
          V[x] |= V[y];
          V[0xF] = 0; // CHIP-8 spec resets VF
          break;
        case 0x2:
          V[x] &= V[y];
          V[0xF] = 0;
          break;
        case 0x3:
          V[x] ^= V[y];
          V[0xF] = 0;
          break;
        case 0x4: { // ADD with carry
          const sum = V[x] + V[y];
          V[x] = sum & 0xFF;
          V[0xF] = sum > 0xFF ? 1 : 0;
          break;
        }
        case 0x5: { // SUB Vx - Vy
          const borrow = V[x] >= V[y] ? 1 : 0;
          V[x] = (V[x] - V[y]) & 0xFF;
          V[0xF] = borrow;
          break;
        }
        case 0x6: { // SHR
          const lsb = V[x] & 0x1;
          V[x] = V[x] >> 1;
          V[0xF] = lsb;
          break;
        }
        case 0x7: { // FIX #5: SUBN Vy - Vx (was completely wrong)
          const borrow = V[y] >= V[x] ? 1 : 0;
          V[x] = (V[y] - V[x]) & 0xFF;
          V[0xF] = borrow;
          break;
        }
        case 0xE: { // FIX #5: SHL (was completely wrong)
          const msb = (V[x] >> 7) & 0x1;
          V[x] = (V[x] << 1) & 0xFF;
          V[0xF] = msb;
          break;
        }
      }
      break;

    // --- 0x9xy0: SNE Vx, Vy ---
    case 0x9000:
      if (V[x] !== V[y]) pc += 2;
      break;

    // --- 0xAnnn: LD I, nnn ---
    case 0xA000:
      I = nnn;  // FIX #1/#12: I was const
      break;

    // --- 0xBnnn: JP V0 + nnn ---
    case 0xB000:
      pc = nnn + V[0];
      break;

    // --- 0xCxnn: RND ---
    case 0xC000:
      V[x] = Math.floor(Math.random() * 0x100) & nn; // FIX #9: 0x100 not 0xff
      break;

    // --- 0xDxyn: DRW ---
    case 0xD000: {
      const pixelX = V[x] % 64;
      const pixelY = V[y] % 32;
      V[0xF] = 0;                                     // FIX #10: was v[f]
      for (let row = 0; row < n; row++) {
        const spriteByte = Memory[I + row];
        for (let col = 0; col < 8; col++) {
          const spritePixel = (spriteByte >> (7 - col)) & 1;
          const drawY = pixelY + row;
          const drawX = pixelX + col;
          // Clip to screen edges
          if (drawY >= 32 || drawX >= 64) continue;
          if (spritePixel === 1) {
            if (display[drawY][drawX] === 1) {        // FIX #4: correct 2D indexing
              V[0xF] = 1;
            }
            display[drawY][drawX] ^= 1;
          }
        }
      }
      break;
    }

    // --- 0xEx__: Key ops ---
    case 0xE000:
      if (nn === 0x9E) {
        if (keyState[V[x]]) pc += 2;
      } else if (nn === 0xA1) {
        if (!keyState[V[x]]) pc += 2;
      }
      break;

    // --- 0xFx__: Misc ---
    case 0xF000:
      switch (nn) {
        case 0x07:
          V[x] = dt[0];
          break;
        case 0x0A: { // FIX #7: keyPressed scope/brace mismatch fixed
          let keyPressed = false;
          for (let k = 0; k < 16; k++) {
            if (keyState[k]) {
              V[x] = k;
              keyPressed = true;
              break;
            }
          }
          if (!keyPressed) pc -= 2; // Block until key pressed
          break;
        }
        case 0x15:
          dt[0] = V[x];
          break;
        case 0x18:
          st[0] = V[x];
          break;
        case 0x1E:
          I = (I + V[x]) & 0xFFF;
          break;
        case 0x29: // FIX #8: set I to font address, don't copy bytes
          I = FONT_START + V[x] * 5;
          break;
        case 0x33:
          Memory[I]     = Math.floor(V[x] / 100);
          Memory[I + 1] = Math.floor((V[x] % 100) / 10);
          Memory[I + 2] = V[x] % 10;
          break;
        case 0x55:
          for (let i = 0; i <= x; i++) {
            Memory[I + i] = V[i];
          }
          break;
        case 0x65:
          for (let i = 0; i <= x; i++) {
            V[i] = Memory[I + i];
          }
          break;
      }
      break;
  }
};

const step = () => {
  const opcode = Fetch();
  Decode(opcode);
};

const tickTimers = () => {
  if (dt[0] > 0) dt[0]--;
  if (st[0] > 0) st[0]--;
};

const loadROM = (romBytes) => {
  for (let i = 0; i < romBytes.length; i++) {
    Memory[0x200 + i] = romBytes[i];
  }
};

export { Memory, V, display, keyState, dt, st, step, tickTimers, loadROM };