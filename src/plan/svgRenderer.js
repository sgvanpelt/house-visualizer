/**
 * Parametric 2D CAD SVG Blueprint Renderer driven by houseData.json.
 */
export function renderPlanSVG(svgEl, state) {
  const { house, floor: fid, preset, selectedWallId, planPan, showFurniture, showDimensions, showLabels } = state;
  const floorData = house.floors.find(f => f.id === fid);
  if (!floorData) return;

  const rooms = floorData.rooms || [];
  const walls = house.walls.filter(w => w.floor === fid && (!w.presetOnly || w.presetOnly === preset));

  const scale = 82; // px per meter
  const ox = 195;
  const oy = 250;
  const tx = x => ox + x * scale;
  const ty = z => oy + z * scale;

  const vbW = 940;
  const vbH = 1040;
  const zoom = planPan.zoom;
  const vw = vbW / zoom;
  const vh = vbH / zoom;
  const vx = (vbW - vw) / 2 - planPan.x;
  const vy = (vbH - vh) / 2 - planPan.y;
  svgEl.setAttribute('viewBox', `${vx} ${vy} ${vw} ${vh}`);

  let out = `
    <defs>
      <pattern id="cad-grid" width="${scale / 2}" height="${scale / 2}" patternUnits="userSpaceOnUse">
        <path d="M ${scale / 2} 0 L 0 0 0 ${scale / 2}" fill="none" stroke="#eef2f6" stroke-width="1"/>
      </pattern>
    </defs>
    <rect x="-1400" y="-1400" width="3800" height="3800" fill="url(#cad-grid)" />
  `;

  // Room fills (supports both polygon and rectangular bounds)
  for (const r of rooms) {
    let fill = '#faf8f3';
    if (r.id === '1.08') fill = '#eef6f0';
    else if (r.id === '1.04') fill = preset === 'desired' ? '#e5e7eb' : '#f7efe6';
    else if (r.id === '1.07') fill = preset === 'desired' ? '#ece8e2' : '#f6f0e6';
    else if (r.id === '0.01') fill = '#f1f5f9';

    if (r.polygon && r.polygon.length >= 3) {
      const pts = r.polygon.map(([px, pz]) => `${tx(px)},${ty(pz)}`).join(' ');
      out += `<polygon points="${pts}" fill="${fill}" stroke="#e2e8f0" stroke-width="1"/>`;
    } else if (r.bounds) {
      const { x1, z1, x2, z2 } = r.bounds;
      out += `<rect x="${tx(x1)}" y="${ty(z1)}" width="${(x2 - x1) * scale}" height="${(z2 - z1) * scale}" fill="${fill}" stroke="#e2e8f0" stroke-width="1"/>`;
    }
  }

  // Stairs schematic per floor
  if (fid === '0F') {
    for (let i = 0; i < 13; i++) {
      const sx = tx(1.72 + i * 0.18);
      out += `<line x1="${sx}" y1="${ty(0.24)}" x2="${sx}" y2="${ty(1.16)}" stroke="#64748b" stroke-width="1.3"/>`;
    }
    out += `<line x1="${tx(1.75)}" y1="${ty(0.7)}" x2="${tx(3.85)}" y2="${ty(0.7)}" stroke="#0f172a" stroke-width="1.6"/>`;
    out += `<polygon points="${tx(3.92)},${ty(0.7)} ${tx(3.78)},${ty(0.63)} ${tx(3.78)},${ty(0.77)}" fill="#0f172a"/>`;
    out += `<text x="${tx(2.82)}" y="${ty(0.98)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">UP 1F →</text>`;
    out += `<text x="${tx(-0.18)}" y="${ty(0.73)}" text-anchor="end" font-size="9" font-weight="700" fill="#0f172a">ENTREE →</text>`;
  } else if (fid === '1F') {
    if (preset === 'current') {
      // Solid structural infill for wall voids (between 1.02 SW niche, behind compact 1.03 Toilet z=3.56..4.25, and left of alcove)
      out += `<polygon points="${tx(2.15)},${ty(3.18)} ${tx(3.25)},${ty(3.18)} ${tx(3.25)},${ty(3.56)} ${tx(4.2)},${ty(3.56)} ${tx(4.2)},${ty(4.25)} ${tx(3.25)},${ty(4.25)} ${tx(3.25)},${ty(3.88)} ${tx(2.48)},${ty(3.88)} ${tx(2.48)},${ty(4.25)} ${tx(2.15)},${ty(4.25)}" fill="#e2e8f0" stroke="none"/>`;
    } else {
      // Desired: open South walkthrough passage (x=2.48..3.25, z=3.18..4.25) with solid left pier & rear of 1.03 Toilet
      out += `<rect x="${tx(2.48)}" y="${ty(3.18)}" width="${0.77 * scale}" height="${0.7 * scale}" fill="#faf8f3" stroke="none"/>`;
      out += `<rect x="${tx(2.15)}" y="${ty(3.18)}" width="${0.33 * scale}" height="${1.07 * scale}" fill="#e2e8f0" stroke="none"/>`;
      out += `<rect x="${tx(3.25)}" y="${ty(3.56)}" width="${0.95 * scale}" height="${0.69 * scale}" fill="#e2e8f0" stroke="none"/>`;
    }
    // 1F -> 2F upward quarter-turn winder stairs (West straight -> NW winder -> East top)
    for (let i = 0; i < 7; i++) {
      const sy = ty(0.62 + i * 0.13);
      out += `<line x1="${tx(2.19)}" y1="${sy}" x2="${tx(3.01)}" y2="${sy}" stroke="#64748b" stroke-width="1.2"/>`;
    }
    out += `<line x1="${tx(3.01)}" y1="${ty(0.62)}" x2="${tx(2.19)}" y2="${ty(0.34)}" stroke="#64748b" stroke-width="1.2"/>`;
    out += `<line x1="${tx(3.01)}" y1="${ty(0.62)}" x2="${tx(2.6)}" y2="${ty(0.19)}" stroke="#64748b" stroke-width="1.2"/>`;
    out += `<line x1="${tx(3.01)}" y1="${ty(0.62)}" x2="${tx(3.01)}" y2="${ty(0.19)}" stroke="#64748b" stroke-width="1.2"/>`;
    out += `<line x1="${tx(2.6)}" y1="${ty(1.42)}" x2="${tx(2.6)}" y2="${ty(0.46)}" stroke="#0f172a" stroke-width="1.4"/>`;
    out += `<polygon points="${tx(2.6)},${ty(0.36)} ${tx(2.53)},${ty(0.5)} ${tx(2.67)},${ty(0.5)}" fill="#0f172a"/>`;
    out += `<text x="${tx(2.6)}" y="${ty(0.3)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">UP 2F ↑</text>`;
    // 1F -> 0F downward stairs behind diagonal street-stair door
    for (let i = 0; i < 5; i++) {
      const sx = tx(3.72 - i * 0.16);
      out += `<line x1="${sx}" y1="${ty(0.28)}" x2="${sx}" y2="${ty(1.12)}" stroke="#64748b" stroke-width="1.2"/>`;
    }
    out += `<line x1="${tx(3.86)}" y1="${ty(0.72)}" x2="${tx(3.16)}" y2="${ty(0.72)}" stroke="#0f172a" stroke-width="1.3"/>`;
    out += `<polygon points="${tx(3.08)},${ty(0.72)} ${tx(3.2)},${ty(0.66)} ${tx(3.2)},${ty(0.78)}" fill="#0f172a"/>`;
    out += `<text x="${tx(3.64)}" y="${ty(1.06)}" text-anchor="middle" font-size="9" font-weight="700" fill="#0f172a">DOWN 0F ←</text>`;
  } else if (fid === '2F') {
    // Solid structural infill for 1.10 Bedroom/Office alcove block
    out += `<rect x="${tx(1.3)}" y="${ty(3.35)}" width="${0.85 * scale}" height="${0.77 * scale}" fill="#e2e8f0" stroke="none"/>`;
    // 1.07 Open North Stairwell going down Westward to 1F + balustrade rail
    out += `<rect x="${tx(2.15)}" y="${ty(0.18)}" width="${2.05 * scale}" height="${1.04 * scale}" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>`;
    for (let i = 0; i < 8; i++) {
      const sx = tx(4.02 - i * 0.22);
      out += `<line x1="${sx}" y1="${ty(0.22)}" x2="${sx}" y2="${ty(1.18)}" stroke="#64748b" stroke-width="1.2"/>`;
    }
    out += `<line x1="${tx(4.05)}" y1="${ty(0.7)}" x2="${tx(2.55)}" y2="${ty(0.7)}" stroke="#0f172a" stroke-width="1.4"/>`;
    out += `<polygon points="${tx(2.45)},${ty(0.7)} ${tx(2.6)},${ty(0.64)} ${tx(2.6)},${ty(0.76)}" fill="#0f172a"/>`;
    out += `<text x="${tx(3.25)}" y="${ty(1.06)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#334155">DOWN 1F ←</text>`;
    // Balustrade guard line on West side of stairwell (x=2.52..3.18 at z=1.22)
    out += `<line x1="${tx(2.52)}" y1="${ty(1.22)}" x2="${tx(3.18)}" y2="${ty(1.22)}" stroke="#0f172a" stroke-width="3"/>`;
    // 1.07 Built-in white hallway cupboard on West wall (z=1.24..2.22)
    out += `<rect x="${tx(2.16)}" y="${ty(1.24)}" width="${0.36 * scale}" height="${0.96 * scale}" fill="#e2e8f0" stroke="#475569" stroke-width="1.2"/>`;
    // 2 steps up to 1.08 Sunroom along East wall (z=1.36..2.86)
    out += `<rect x="${tx(3.72)}" y="${ty(1.36)}" width="${0.46 * scale}" height="${1.5 * scale}" fill="#fef3c7" stroke="#92400e" stroke-width="1"/>`;
    out += `<line x1="${tx(3.95)}" y1="${ty(1.36)}" x2="${tx(3.95)}" y2="${ty(2.86)}" stroke="#92400e" stroke-width="1"/>`;
    // Loft hatch symbol (dakl.) centered in 1.09 (3.00m x 1.90m)
    out += `<rect x="${tx(4.22)}" y="${ty(4.8)}" width="${0.72 * scale}" height="${0.72 * scale}" fill="none" stroke="#475569" stroke-width="1.5" stroke-dasharray="6 4"/>`;
    out += `<text x="${tx(4.58)}" y="${ty(5.2)}" text-anchor="middle" font-size="10" font-weight="700" fill="#334155">dakl.</text>`;
  }

  // Toggleable 2D Furniture & Fixtures architectural CAD line art (synced with Current vs Desired)
  const plantIcon = (px, pz, r = 0.22) => {
    const cx = tx(px);
    const cy = ty(pz);
    const rr = r * scale;
    let s = `<g stroke="#15803d" fill="#dcfce7" stroke-width="1">`;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      s += `<ellipse cx="${cx + Math.cos(a) * rr * 0.45}" cy="${cy + Math.sin(a) * rr * 0.45}" rx="${rr * 0.5}" ry="${rr * 0.24}" transform="rotate(${(a * 180) / Math.PI} ${cx + Math.cos(a) * rr * 0.45} ${cy + Math.sin(a) * rr * 0.45})"/>`;
    }
    return s + `<circle cx="${cx}" cy="${cy}" r="${rr * 0.2}" fill="#15803d"/></g>`;
  };

  if (showFurniture) {
    if (fid === '0F') {
      // Green/dark entry mat inside West street door + MK cupboard on North wall
      out += `<rect x="${tx(0.28)}" y="${ty(0.42)}" width="${0.56 * scale}" height="${0.68 * scale}" fill="#d1fae5" stroke="#065f46" stroke-width="1.1"/>`;
      out += `<rect x="${tx(0.37)}" y="${ty(0.18)}" width="${0.78 * scale}" height="${0.34 * scale}" fill="#fff" stroke="#475569" stroke-width="1.2"/>`;
      out += `<text x="${tx(0.76)}" y="${ty(0.39)}" text-anchor="middle" font-size="8" font-weight="700" fill="#475569">MK</text>`;
    } else if (fid === '1F') {
      // 1.03 Toilet sculpted WC icon (cistern + oval bowl)
      out += `<rect x="${tx(3.53)}" y="${ty(3.36)}" width="${0.38 * scale}" height="${0.16 * scale}" rx="2" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
      out += `<ellipse cx="${tx(3.72)}" cy="${ty(3.16)}" rx="${0.18 * scale}" ry="${0.22 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
      if (preset === 'current') {
        // Current 1.04 Bathroom: North tub with inner basin/drain, East vanity+sink, SE quarter-round shower, SW CV boiler
        out += `<rect x="${tx(4.25)}" y="${ty(0.24)}" width="${1.72 * scale}" height="${0.76 * scale}" rx="5" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
        out += `<rect x="${tx(4.33)}" y="${ty(0.31)}" width="${1.56 * scale}" height="${0.62 * scale}" rx="12" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
        out += `<circle cx="${tx(4.48)}" cy="${ty(0.62)}" r="2.8" fill="#94a3b8"/>`;
        out += `<rect x="${tx(5.52)}" y="${ty(1.78)}" width="${0.46 * scale}" height="${1.02 * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
        out += `<ellipse cx="${tx(5.74)}" cy="${ty(2.28)}" rx="${0.14 * scale}" ry="${0.22 * scale}" fill="#f8fafc" stroke="#94a3b8" stroke-width="1"/>`;
        out += `<path d="M ${tx(6.0)} ${ty(3.28)} A ${0.88 * scale} ${0.88 * scale} 0 0 0 ${tx(5.12)} ${ty(4.16)} L ${tx(6.0)} ${ty(4.16)} Z" fill="#fff" stroke="#64748b" stroke-width="1.3"/>`;
        out += `<circle cx="${tx(5.75)}" cy="${ty(3.85)}" r="2.8" fill="#94a3b8"/>`;
        out += `<rect x="${tx(4.28)}" y="${ty(3.78)}" width="${0.44 * scale}" height="${0.34 * scale}" fill="#fff" stroke="#0f172a" stroke-width="1.3"/>`;
        out += `<text x="${tx(4.5)}" y="${ty(3.99)}" text-anchor="middle" font-size="8.5" font-weight="700" fill="#0f172a">CV</text>`;
      } else {
        // Desired 1.04 Bathroom: North oak cabinet + NE W/D drum icon, East vanity+sink oval, SE walk-in shower + linear drain
        out += `<rect x="${tx(4.3)}" y="${ty(0.22)}" width="${0.96 * scale}" height="${0.44 * scale}" fill="#fef3c7" stroke="#92400e" stroke-width="1.1"/>`;
        out += `<rect x="${tx(5.35)}" y="${ty(0.25)}" width="${0.62 * scale}" height="${0.62 * scale}" rx="3" fill="#fff" stroke="#475569" stroke-width="1.3"/>`;
        out += `<circle cx="${tx(5.66)}" cy="${ty(0.56)}" r="${0.19 * scale}" fill="none" stroke="#94a3b8" stroke-width="1"/>`;
        out += `<text x="${tx(5.66)}" y="${ty(0.6)}" text-anchor="middle" font-size="7.5" font-weight="700" fill="#475569">W/D</text>`;
        out += `<rect x="${tx(5.52)}" y="${ty(1.5)}" width="${0.48 * scale}" height="${0.92 * scale}" fill="#fef3c7" stroke="#92400e" stroke-width="1.2"/>`;
        out += `<rect x="${tx(5.6)}" y="${ty(1.66)}" width="${0.3 * scale}" height="${0.6 * scale}" rx="4" fill="#fff" stroke="#64748b" stroke-width="1"/>`;
        out += `<rect x="${tx(4.9)}" y="${ty(2.99)}" width="${1.12 * scale}" height="${0.14 * scale}" fill="#64748b"/>`;
        out += `<rect x="${tx(5.81)}" y="${ty(3.21)}" width="${0.06 * scale}" height="${0.78 * scale}" fill="#cbd5e1" stroke="#64748b" stroke-width="0.9"/>`;
        out += `<text x="${tx(5.4)}" y="${ty(3.64)}" text-anchor="middle" font-size="8" fill="#475569">Shower</text>`;
      }
      // 1.05 Couch removed per user request; potted plant icon in SW corner + Current wine/display items
      out += plantIcon(0.62, 5.78, 0.28);
      if (preset === 'current') {
        out += `<rect x="${tx(1.85)}" y="${ty(0.63)}" width="${0.24 * scale}" height="${0.78 * scale}" fill="#e2e8f0" stroke="#475569" stroke-width="1.1"/>`;
        out += `<rect x="${tx(2.58)}" y="${ty(3.92)}" width="${0.56 * scale}" height="${0.32 * scale}" fill="#e2e8f0" stroke="#475569" stroke-width="1.1"/>`;
        out += `<rect x="${tx(3.32)}" y="${ty(5.71)}" width="${0.4 * scale}" height="${0.48 * scale}" fill="#fff" stroke="#64748b" stroke-width="1.1"/>`;
        out += `<rect x="${tx(5.4)}" y="${ty(4.36)}" width="${0.58 * scale}" height="${1.8 * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
      } else {
        // Desired open kitchen: peninsula bar + 2 round stools + South sink/4-burner hob + East tall cabinets
        out += `<rect x="${tx(3.79)}" y="${ty(5.08)}" width="${0.58 * scale}" height="${1.12 * scale}" fill="#fef3c7" stroke="#92400e" stroke-width="1.2"/>`;
        out += `<circle cx="${tx(3.58)}" cy="${ty(5.36)}" r="${0.16 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
        out += `<circle cx="${tx(3.58)}" cy="${ty(5.9)}" r="${0.16 * scale}" fill="#fff" stroke="#475569" stroke-width="1.1"/>`;
        out += `<rect x="${tx(4.37)}" y="${ty(5.61)}" width="${1.04 * scale}" height="${0.58 * scale}" fill="#dbeafe" stroke="#1e3a8a" stroke-width="1.1"/>`;
        out += `<rect x="${tx(4.38)}" y="${ty(5.72)}" width="${0.36 * scale}" height="${0.3 * scale}" rx="2" fill="#f8fafc" stroke="#475569" stroke-width="1"/>`;
        // 4 induction cooktop rings
        [[4.98, 5.8], [5.22, 5.8], [4.98, 5.99], [5.22, 5.99]].forEach(([bx, bz]) => {
          out += `<circle cx="${tx(bx)}" cy="${ty(bz)}" r="${0.065 * scale}" fill="none" stroke="#1e293b" stroke-width="1.1"/>`;
        });
        out += `<rect x="${tx(5.4)}" y="${ty(4.36)}" width="${0.6 * scale}" height="${1.8 * scale}" fill="#dbeafe" stroke="#1e3a8a" stroke-width="1.2"/>`;
      }
      // 1.05b Bar Lounge: East oak deck strip + West sideboard + mini wine fridge + oil-drum table + 3 bar stools + East PVC curtain
      out += `<rect x="${tx(1.72)}" y="${ty(-1.54)}" width="${0.36 * scale}" height="${1.52 * scale}" fill="#f5e6cf" stroke="#b45309" stroke-width="0.8"/>`;
      out += `<rect x="${tx(0.18)}" y="${ty(-1.52)}" width="${0.42 * scale}" height="${1.04 * scale}" rx="2" fill="#e7e5e4" stroke="#57534e" stroke-width="1.2"/>`;
      out += `<rect x="${tx(0.18)}" y="${ty(-0.45)}" width="${0.4 * scale}" height="${0.42 * scale}" rx="2" fill="#f1f5f9" stroke="#475569" stroke-width="1.1"/>`;
      out += `<circle cx="${tx(1.18)}" cy="${ty(-0.78)}" r="${0.28 * scale}" fill="#334155" stroke="#0f172a" stroke-width="1.3"/>`;
      [[0.9, -0.42], [1.46, -0.42], [1.18, -1.16]].forEach(([sx, sz]) => {
        out += `<circle cx="${tx(sx)}" cy="${ty(sz)}" r="${0.15 * scale}" fill="#fff" stroke="#475569" stroke-width="1"/>`;
      });
      out += `<line x1="${tx(2.15)}" y1="${ty(-0.94)}" x2="${tx(2.15)}" y2="${ty(0.0)}" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="4 3" pointer-events="none"/>`;
    } else if (fid === '2F') {
      // 1.08 Sunroom: North wicker lounge sofa (3 cushion lines), burgundy armchair, torus-rimmed Lay-Z-Spa
      out += `<rect x="${tx(4.34)}" y="${ty(0.2)}" width="${1.62 * scale}" height="${0.8 * scale}" rx="4" fill="#fef3c7" stroke="#78350f" stroke-width="1.2"/>`;
      out += `<line x1="${tx(4.88)}" y1="${ty(0.24)}" x2="${tx(4.88)}" y2="${ty(0.96)}" stroke="#b45309" stroke-width="0.9"/>`;
      out += `<line x1="${tx(5.42)}" y1="${ty(0.24)}" x2="${tx(5.42)}" y2="${ty(0.96)}" stroke="#b45309" stroke-width="0.9"/>`;
      out += `<rect x="${tx(4.32)}" y="${ty(2.22)}" width="${0.48 * scale}" height="${0.52 * scale}" rx="4" fill="#fce7f3" stroke="#831843" stroke-width="1.1"/>`;
      out += `<circle cx="${tx(5.15)}" cy="${ty(3.44)}" r="${0.74 * scale}" fill="#dbeafe" stroke="#1d4ed8" stroke-width="1.4"/>`;
      out += `<circle cx="${tx(5.15)}" cy="${ty(3.44)}" r="${0.58 * scale}" fill="none" stroke="#60a5fa" stroke-width="1.1"/>`;
      out += `<text x="${tx(5.15)}" y="${ty(3.48)}" text-anchor="middle" font-size="9.5" font-weight="700" fill="#1e40af">Spa</text>`;
      // 1.10 Bedroom: single bed (0.90 × 1.94m) right next to East side table + 1 centered South pillow + NW plant
      out += `<rect x="${tx(0.76)}" y="${ty(1.31)}" width="${0.9 * scale}" height="${1.94 * scale}" rx="4" fill="#fff" stroke="#475569" stroke-width="1.2"/>`;
      out += `<line x1="${tx(0.76)}" y1="${ty(2.58)}" x2="${tx(1.66)}" y2="${ty(2.58)}" stroke="#94a3b8" stroke-width="1.1"/>`;
      out += `<rect x="${tx(0.89)}" y="${ty(2.86)}" width="${0.64 * scale}" height="${0.34 * scale}" rx="3" fill="#f1f5f9" stroke="#64748b" stroke-width="1"/>`;
      out += `<rect x="${tx(1.72)}" y="${ty(2.36)}" width="${0.36 * scale}" height="${0.92 * scale}" fill="#e2e8f0" stroke="#475569" stroke-width="1.1"/>`;
      out += `<rect x="${tx(0.89)}" y="${ty(3.38)}" width="${0.34 * scale}" height="${0.72 * scale}" fill="#fff" stroke="#64748b" stroke-width="1.1"/>`;
      out += plantIcon(0.48, 0.56, 0.22);
      // 1.10 Home Office pine wardrobe & South-wall desk with triple monitor bars
      out += `<rect x="${tx(1.31)}" y="${ty(4.2)}" width="${0.82 * scale}" height="${0.52 * scale}" fill="#fef3c7" stroke="#92400e" stroke-width="1.1"/>`;
      out += `<rect x="${tx(0.84)}" y="${ty(5.38)}" width="${1.44 * scale}" height="${0.76 * scale}" fill="#fff" stroke="#64748b" stroke-width="1.2"/>`;
      out += `<line x1="${tx(0.95)}" y1="${ty(5.96)}" x2="${tx(1.32)}" y2="${ty(5.99)}" stroke="#0f172a" stroke-width="2.2"/>`;
      out += `<line x1="${tx(1.35)}" y1="${ty(6.02)}" x2="${tx(1.77)}" y2="${ty(6.02)}" stroke="#0f172a" stroke-width="2.2"/>`;
      out += `<line x1="${tx(1.8)}" y1="${ty(5.99)}" x2="${tx(2.17)}" y2="${ty(5.96)}" stroke="#0f172a" stroke-width="2.2"/>`;
      // 1.07 Upright Fridge (near SW door corner)
      out += `<rect x="${tx(2.22)}" y="${ty(2.44)}" width="${0.56 * scale}" height="${0.58 * scale}" fill="#fff" stroke="#475569" stroke-width="1.2"/>`;
      out += `<text x="${tx(2.5)}" y="${ty(2.77)}" text-anchor="middle" font-size="8.5" fill="#475569">Fridge</text>`;
    }
  }

  // Walls + Openings (clickable)
  for (const w of walls) {
    const dx = w.x2 - w.x1;
    const dz = w.z2 - w.z1;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;

    const ux = dx / len;
    const uz = dz / len;
    const nx = -uz;
    const nz = ux;
    const isSel = selectedWallId === w.id;
    const thickness = w.thickness || 0.14;
    const sw = Math.max(4, thickness * scale);
    const stroke = w.removed
      ? '#fca5a5'
      : isSel
        ? '#06b6d4'
        : w.exterior
          ? '#0f172a'
          : '#334155';
    const dash = w.removed ? 'stroke-dasharray="6 5"' : '';

    out += `<line class="wall-svg" data-wall-id="${w.id}" x1="${tx(w.x1)}" y1="${ty(w.z1)}" x2="${tx(w.x2)}" y2="${ty(w.z2)}" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="square" ${dash}/>`;

    if (!w.removed) {
      for (const op of (w.openings || []).filter(o => !o.presetOnly || o.presetOnly === preset)) {
        const opType = preset === 'desired' && op.desiredType ? op.desiredType : op.type;
        const opOff = preset === 'desired' && op.desiredOffset !== undefined ? op.desiredOffset : op.offset;
        const opW = preset === 'desired' && op.desiredWidth !== undefined ? op.desiredWidth : op.width;
        const ox1 = w.x1 + ux * opOff;
        const oz1 = w.z1 + uz * opOff;
        const ox2 = w.x1 + ux * (opOff + opW);
        const oz2 = w.z1 + uz * (opOff + opW);
        out += `<line x1="${tx(ox1)}" y1="${ty(oz1)}" x2="${tx(ox2)}" y2="${ty(oz2)}" stroke="#ffffff" stroke-width="${sw + 2}" pointer-events="none"/>`;

        if (opType === 'window') {
          // Crisp architectural double-line window glazing with frame ticks
          const off = 2.6;
          out += `<line x1="${tx(ox1) + nx * off}" y1="${ty(oz1) + nz * off}" x2="${tx(ox2) + nx * off}" y2="${ty(oz2) + nz * off}" stroke="#0284c7" stroke-width="1.5" pointer-events="none"/>`;
          out += `<line x1="${tx(ox1) - nx * off}" y1="${ty(oz1) - nz * off}" x2="${tx(ox2) - nx * off}" y2="${ty(oz2) - nz * off}" stroke="#0284c7" stroke-width="1.5" pointer-events="none"/>`;
          out += `<line x1="${tx(ox1) + nx * 4}" y1="${ty(oz1) + nz * 4}" x2="${tx(ox1) - nx * 4}" y2="${ty(oz1) - nz * 4}" stroke="#0f172a" stroke-width="1.4" pointer-events="none"/>`;
          out += `<line x1="${tx(ox2) + nx * 4}" y1="${ty(oz2) + nz * 4}" x2="${tx(ox2) - nx * 4}" y2="${ty(oz2) - nz * 4}" stroke="#0f172a" stroke-width="1.4" pointer-events="none"/>`;
        } else if (opType === 'door') {
          const rPx = opW * scale;
          const lx = tx(ox1 + nx * opW);
          const ly = ty(oz1 + nz * opW);
          out += `<line x1="${tx(ox1)}" y1="${ty(oz1)}" x2="${lx}" y2="${ly}" stroke="#0f172a" stroke-width="2" pointer-events="none"/>`;
          out += `<path d="M ${lx} ${ly} A ${rPx} ${rPx} 0 0 1 ${tx(ox2)} ${ty(oz2)}" fill="none" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="3 3" pointer-events="none"/>`;
        }
      }
    }
  }

  // Room Labels & Smoke Detectors
  if (showLabels) {
    for (const r of rooms) {
      if (r.smokeDetector) {
        out += `<circle cx="${tx(r.smokeDetector.x)}" cy="${ty(r.smokeDetector.z)}" r="5.5" fill="#dc2626" stroke="#fff" stroke-width="1.5"/>`;
      }
      if (r.labelPos) {
        out += `<text x="${tx(r.labelPos[0])}" y="${ty(r.labelPos[1])}" text-anchor="middle" font-size="12" font-weight="700" fill="#0f172a">${r.name}</text>`;
        if (r.blueprintNote) {
          out += `<text x="${tx(r.labelPos[0])}" y="${ty(r.labelPos[1]) + 14}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#64748b">${r.blueprintNote}</text>`;
        }
      }
      if (r.secondaryLabel) {
        out += `<text x="${tx(r.secondaryLabel.pos[0])}" y="${ty(r.secondaryLabel.pos[1])}" text-anchor="middle" font-size="11" font-weight="700" fill="#334155">${r.secondaryLabel.text}</text>`;
      }
    }
  }

  // Metric Dimensions, Scale Bar & North Arrow
  if (showDimensions) {
    const fw = house.footprint?.width || 6.2;
    const fd = house.footprint?.depth || 6.4;
    out += `
      <line x1="${tx(0)}" y1="${ty(fd + 0.35)}" x2="${tx(fw)}" y2="${ty(fd + 0.35)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(0)}" y1="${ty(fd + 0.25)}" x2="${tx(0)}" y2="${ty(fd + 0.45)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(fw)}" y1="${ty(fd + 0.25)}" x2="${tx(fw)}" y2="${ty(fd + 0.45)}" stroke="#334155" stroke-width="1.2"/>
      <text x="${tx(fw / 2)}" y="${ty(fd + 0.55)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a">${fw.toFixed(2)} m</text>

      <line x1="${tx(-0.48)}" y1="${ty(0)}" x2="${tx(-0.48)}" y2="${ty(fd)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(-0.58)}" y1="${ty(0)}" x2="${tx(-0.38)}" y2="${ty(0)}" stroke="#334155" stroke-width="1.2"/>
      <line x1="${tx(-0.58)}" y1="${ty(fd)}" x2="${tx(-0.38)}" y2="${ty(fd)}" stroke="#334155" stroke-width="1.2"/>
      <text x="${tx(-0.68)}" y="${ty(fd / 2)}" text-anchor="middle" font-size="11.5" font-weight="700" fill="#0f172a" transform="rotate(-90 ${tx(-0.68)} ${ty(fd / 2)})">${fd.toFixed(2)} m</text>

      <!-- North Compass -->
      <g transform="translate(${tx(fw + 0.55)}, ${ty(0.55)})">
        <circle r="18" fill="#fff" stroke="#cbd5e1" stroke-width="1.2"/>
        <polygon points="0,-12 5,4 0,0 -5,4" fill="#0f172a"/>
        <text y="-15" text-anchor="middle" font-size="10" font-weight="800" fill="#0f172a">N</text>
      </g>

      <!-- Scale Bar (2m) -->
      <g transform="translate(${tx(fw - 2.0)}, ${ty(fd + 0.85)})">
        <rect x="0" y="0" width="${scale}" height="6" fill="#0f172a"/>
        <rect x="${scale}" y="0" width="${scale}" height="6" fill="#fff" stroke="#0f172a" stroke-width="1"/>
        <text x="0" y="18" font-size="9.5" fill="#475569">0</text>
        <text x="${scale}" y="18" text-anchor="middle" font-size="9.5" fill="#475569">1m</text>
        <text x="${scale * 2}" y="18" text-anchor="middle" font-size="9.5" fill="#475569">2m</text>
      </g>
    `;
  }

  svgEl.innerHTML = out;
}
