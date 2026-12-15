// Coordinates are in the panorama's 1900 x 828 artwork. Match the CSS
// background-size: cover and background-position: 62% 15% of the upper 71%.
export function skyFrame(width, height) {
  const scale = Math.max(width / 1900, (height * 0.71) / 828);
  return { scale, x: (width - 1900 * scale) * 0.62, y: (height * 0.71 - 828 * scale) * 0.15 };
}

const { sin, cos, exp, floor, min, max } = Math;
const clamp = (x) => max(0, min(1, x));
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, f) => a + f * (b - a);

// Periodic value noise, shared by the advected vapour and the valley fog.
const cells = Float32Array.from({ length: 65536 }, (_, i) => {
  const x = sin(i * 83.751 + 3.45) * 43758.5453;
  return x - floor(x);
});
function noise(x, y) {
  const i = floor(x),
    j = floor(y);
  const a = (j & 255) << 8,
    b = ((j + 1) & 255) << 8;
  const l = i & 255,
    r = (i + 1) & 255;
  const f = ease(x - i);
  return mix(mix(cells[a + l], cells[a + r], f), mix(cells[b + l], cells[b + r], f), ease(y - j));
}

// The summit vent is at (1259, 66). Feed overlapping thermals up from
// the rim, expanding and losing density as the crosswind carries them east.
function vapour(canvas) {
  canvas.width = 166;
  canvas.height = 67;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(166, 67);
  const field = new Float32Array(166 * 67);
  return (time) => {
    field.fill(0);
    const clock = time * 1.45;
    for (let i = 0; i < 28; i++) {
      const age = (i + clock - floor(clock)) / 28;
      const id = i - floor(clock);
      const x = 21 + 121 * age ** 1.68 + age * 4 * sin(4 * id);
      const y = 67 - 43 * (1 - exp(-4.5 * age)) + age * (5 * sin(id * 3.8) + 4 * sin(age * 11 - time * 0.52));
      const r = (9.5 + 15 * age ** 0.68) * (1 + 0.16 * cos(id * 7.9));
      const strength = (1 - age ** 2) * ease(min(1, age * 15));
      for (let j = max(0, floor(y - r)); j < min(67, y + r); j++) {
        for (let k = max(0, floor(x - r)); k < min(166, x + r); k++) {
          const d = 1 - ((k - x) ** 2 + (j - y) ** 2) / (r * r);
          if (d > 0) field[j * 166 + k] += d * d * strength;
        }
      }
    }
    for (let j = 0; j < 67; j++) {
      for (let k = 0; k < 166; k++) {
        const n = j * 166 + k;
        if (!field[n]) continue;
        const u = k - time * 6.1,
          v = j + time * 3.6;
        const curl = noise(u / 13, v / 12);
        const detail = 0.54 * curl + 0.31 * noise(u / 5 + curl * 2, v / 5) + 0.15 * noise(u / 2, v / 2);
        field[n] *= max(0, 1 + (detail - 0.56) * 2.5);
      }
    }
    for (let j = 0; j < 67; j++) {
      for (let k = 0; k < 166; k++) {
        const n = j * 166 + k,
          d = field[n];
        // Sunlight scatters along the top and west side of each billow.
        const occlusion = j > 3 && k > 5 ? field[n - 4 * 166 - 6] : 0;
        const light = clamp(0.66 + (d - occlusion) * 0.25 - 0.08 * occlusion);
        const rim = light ** 4;
        pixels.data[n * 4] = 141 + 133 * light;
        pixels.data[n * 4 + 1] = 123 + 77 * light + 41 * rim;
        pixels.data[n * 4 + 2] = 123 + 39 * light + 35 * rim;
        pixels.data[n * 4 + 3] =
          232 *
          (1 - exp(-1.32 * d)) *
          ease(clamp((160 - k) / 93)) *
          ease(clamp((67 - j) / 3)) *
          ease(clamp(j / 9));
      }
    }
    ctx.putImageData(pixels, 0, 0);
    return canvas;
  };
}

// A seamless strip of cumulus. The density field is periodic across its
// width so the same billow can leave one side and re-enter on the other.
function cloudBank(canvas, seed) {
  const width = (canvas.width = 1024);
  const height = (canvas.height = 80);
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(width, height);
  const field = new Float32Array(width * height);
  function sample(x, y, size) {
    // Each octave wraps the 256-cell noise lattice at the strip seam.
    const k = x / size;
    return mix(noise(k + seed, y / size), noise(k + seed - width / size, y / size), ease(x / width));
  }
  for (let x = 0; x < width; x++) {
    const lift = 0.5 * sample(x, 45, 76) + 0.5 * sample(x, 117, 38);
    for (let y = 0; y < height; y++) {
      const j = y * width + x;
      const detail = sample(x, y, 14) + 0.55 * sample(x, y, 6) + 0.28 * sample(x, y, 2);
      const top = 60 - 57 * lift ** 1.7 - (detail - 0.92) * 19;
      const bottom = 62 + (detail - 0.9) * 9;
      field[j] = ease(clamp((y - top) / 5)) * ease(clamp((bottom - y) / 9)) * clamp(0.36 + 1.4 * lift);
    }
  }
  for (let i = 0; i < field.length; i++) {
    const d = field[i];
    if (!d) continue;
    const x = i % width,
      y = floor(i / width);
    const occlusion = (dx, dy) => field[(y - dy) * width + ((x - dx) & 1023)] || 0;
    const rim = 1 - 0.65 * occlusion(2, 1) - 0.35 * occlusion(7, 3);
    const glow = clamp(rim + 0.34 * sample(x, y, 6) + 0.2 * (1 - d) + 0.14 * sample(x, y, 20));
    pixels.data.set([155 + 144 * glow, 94 + 134 * glow, 92 + 46 * glow, 242 * d], i * 4);
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

// Replace the motionless horizon clouds inside the two openings between
// canopy and ridgeline. Feather into the original sky at the edges only.
function horizon(create) {
  const surface = create(),
    mask = create();
  surface.width = mask.width = 1024;
  surface.height = mask.height = 100;
  const ctx = surface.getContext('2d'),
    cut = mask.getContext('2d');
  const bands = [
    [cloudBank(create(), 167), 6, 44, 60, 0.68],
    [cloudBank(create(), 43), 13, 5, 96, 0.94],
  ];
  const alpha = cut.createImageData(1024, 100);
  for (let x = 0; x < 1024; x++) {
    const u = x + 540;
    const edge = min((u - 647) / 88, (1518 - u) / 32);
    const ridge =
      u < 1259
        ? min(137, 65 + (1244 - u) * 0.554)
        : min(135, 65 + (u - 1273) * 0.56, 116 + (u - 1360) * 0.28);
    const canopy = max(
      57,
      83 - (u - 700) * 0.38,
      80 - 0.46 * Math.abs(u - 855),
      69 - 0.33 * Math.abs(u - 810),
    );
    for (let y = 0; y < 100; y++) {
      const v = y + 45;
      alpha.data[(y * 1024 + x) * 4 + 3] = 255 * ease(clamp(min(edge, (v - canopy) / 9, (ridge - v) / 4)));
    }
  }
  cut.putImageData(alpha, 0, 0);
  const sky = ctx.createLinearGradient(0, 0, 0, 100);
  sky.addColorStop(0, '#ffb887');
  sky.addColorStop(0.55, '#ffc37e');
  sky.addColorStop(1, '#ffa669');
  const sunrise = ctx.createLinearGradient(0, 0, 1024, 0);
  sunrise.addColorStop(0, '#ffdf64cc');
  sunrise.addColorStop(0.43, '#ffae5930');
  sunrise.addColorStop(1, '#9b677830');
  return (time) => {
    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, 1024, 100);
    for (const [layer, speed, y, height, opacity] of bands) {
      ctx.globalAlpha = opacity;
      const offset = (time * speed) % 1024;
      ctx.drawImage(layer, offset - 1024, y, 1024, height);
      ctx.drawImage(layer, offset, y, 1024, height);
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = sunrise;
    ctx.fillRect(0, 0, 1024, 100);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.drawImage(mask, 0, 0);
    return surface;
  };
}

// Soft irregular edges keep the fog banks from looking like moving ovals.
function mist(canvas, seed) {
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d'),
    p = ctx.createImageData(256, 64);
  for (let i = 0; i < 256 * 64; i++) {
    const x = i % 256,
      y = floor(i / 256);
    const d = ((x - 128) / 127) ** 2 + ((y - 32) / 31) ** 2;
    const billow = noise(x / 29, y / 22 + seed) + 0.46 * noise(x / 13, y / 9) + 0.22 * noise(x / 5, y / 4);
    const glow = clamp(1.3 - y / 48);
    p.data.set(
      [201 + glow * 54, 187 + glow * 49, 174 + glow * 27, 255 * clamp((billow - 0.4) * (1 - min(1, d)))],
      i * 4,
    );
  }
  ctx.putImageData(p, 0, 0);
  return canvas;
}

// Hanging shoots grow from the dark overhead canopy. Each segment pivots
// from the one above it, so the tips respond most to a passing breeze.
function shoot(ctx, x, y, length, phase, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 9; i++) {
    const wave = sin(t * 1.27 + phase - i * 0.21) + 0.44 * sin(t * 2.05 - phase);
    ctx.rotate(0.093 * sin(i * 2.18 + phase) - 0.02 * wave + 0.027 * sin(phase));
    ctx.strokeStyle = '#312410';
    ctx.beginPath();
    ctx.moveTo(0, -1);
    ctx.lineTo(0, length / 9);
    ctx.stroke();
    ctx.translate(0, length / 9);
    ctx.save();
    ctx.rotate((i % 2 ? -1 : 1) * (0.84 + 0.37 * cos(i * 4.2 + phase)) + 0.11 * wave);
    const l = (0.9 + 0.26 * sin(phase + i * 5)) * (1.04 - 0.076 * i) * min(length * 0.22, 19);
    ctx.scale(l, l);
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(-0.42, 0.31, -0.14, 0.69, 0.07, 1);
    ctx.bezierCurveTo(0.24, 0.52, 0.43, 0.17, 0, 0);
    ctx.fillStyle = i % 3 ? '#26280e' : '#333411';
    ctx.fill();
    ctx.lineWidth = 0.045;
    ctx.strokeStyle = 'rgba(239,175,51,0.38)';
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

// Continue the painted shafts through the humid air above the far bank.
// Occlusion by overhead leaves changes the intensity, never the sun position.
function shafts(ctx, time) {
  ctx.save();
  ctx.translate(239, 57);
  const fade = ctx.createLinearGradient(0, 0, 0, 478);
  fade.addColorStop(0, 'rgba(255,223,142,0)');
  fade.addColorStop(0.31, 'rgba(255,222,151,.13)');
  fade.addColorStop(0.68, 'rgba(255,211,133,.1)');
  fade.addColorStop(1, 'rgba(255,194,114,0)');
  ctx.fillStyle = fade;
  for (const [slope, width] of [
    [0.55, 0.1],
    [0.86, 0.045],
    [1.16, 0.16],
    [1.51, 0.07],
  ]) {
    ctx.globalAlpha = 0.16 + 0.09 * sin(time * 0.78 + slope * 9);
    for (let i = 1; i <= 8; i++) {
      const spread = (width * i) / 8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo((slope - spread) * 478, 478);
      ctx.lineTo((slope + spread) * 478, 478);
      ctx.fill();
    }
  }
  ctx.restore();
}

export function atmosphere(canvas, create = () => document.createElement('canvas')) {
  const ctx = canvas.getContext('2d');
  const clouds = horizon(create);
  const plume = vapour(create());
  const banks = [mist(create(), 8), mist(create(), 26), mist(create(), 31)];
  const layers = [
    // Valley mist, in panorama coordinates.
    [865, 226, 240, 52, 8.5, 0.76],
    [1084, 200, 178, 40, 7, 0.64],
    [1260, 276, 345, 80, 12, 0.9],
    [1454, 225, 240, 54, 9, 0.76],
    [965, 352, 242, 60, 10, 0.65],
  ];
  return (time, width, height) => {
    const { scale, x, y } = skyFrame(width, height);
    ctx.setTransform(canvas.width / width, 0, 0, canvas.height / (height * 0.4), 0, 0);
    ctx.clearRect(0, 0, width, height * 0.4);
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.drawImage(clouds(time), 540, 45);
    for (const [i, [cx, cy, w, h, speed, amount]] of layers.entries()) {
      // Fade at the ends of a drift so the wind never reverses.
      for (let j = 0; j < 2; j++) {
        const f = ((time * speed) / (w * 0.72) + i * 0.37 + j * 0.5) % 1;
        ctx.globalAlpha = amount * sin(f * Math.PI) ** 2;
        ctx.drawImage(
          banks[(i + j) % 3],
          cx + (f * 0.72 - 0.86) * w,
          cy - h * 0.5 + 4 * sin(i + time * 0.31),
          w,
          h,
        );
      }
    }
    ctx.globalAlpha = 1;
    shafts(ctx, time);
    ctx.drawImage(plume(time), 1238, 0);
    for (const [x, y, length] of [
      [386, 32, 91],
      [625, 64, 58],
      [847, 28, 80],
      [988, 5, 53],
      [1537, 18, 111],
      [1591, 10, 63],
    ]) {
      shoot(ctx, x, y, length, x, time);
    }
  };
}
