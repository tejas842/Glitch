export function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function aabbOverlap(a, b) {
  return (
    a.x < b.x + b.w &&
    a.x + a.w > b.x &&
    a.y < b.y + b.h &&
    a.y + a.h > b.y
  );
}

export function circleRectOverlap(cx, cy, r, rect) {
  const nearestX = clamp(cx, rect.x, rect.x + rect.w);
  const nearestY = clamp(cy, rect.y, rect.y + rect.h);
  const dx = cx - nearestX;
  const dy = cy - nearestY;
  return dx * dx + dy * dy <= r * r;
}

export function isOverGap(playerX, playerWidth, gaps) {
  // Require the player's center footprint to be over the gap for fair edge tolerance
  const footLeft = playerX + playerWidth * 0.28;
  const footRight = playerX + playerWidth * 0.72;
  for (let i = 0; i < gaps.length; i++) {
    const g = gaps[i];
    if (footLeft > g.x + 4 && footRight < g.x + g.w - 4) {
      return true;
    }
  }
  return false;
}

export function computeJumpArc(speed, jumpVelocity, gravity) {
  const airTime = (2 * Math.abs(jumpVelocity)) / gravity;
  const maxHeight = (jumpVelocity * jumpVelocity) / (2 * gravity);
  const horizontalDistance = speed * airTime;
  return { airTime, maxHeight, horizontalDistance };
}
