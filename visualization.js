/**
 * 迈克尔逊干涉仪虚拟仿真 - 可视化模块
 * 负责干涉条纹 Canvas 绘制和示波器波形 Canvas 绘制
 */
class VisualizationEngine {
  constructor(fringeCanvasId, scopeCanvasId) {
    this.fringeCanvas = document.getElementById(fringeCanvasId);
    this.scopeCanvas = document.getElementById(scopeCanvasId);
    this.fringeCtx = this.fringeCanvas.getContext('2d');
    this.scopeCtx = this.scopeCanvas.getContext('2d');

    this.animationId = null;
    this.lastTime = 0;
    this.simulation = null; // 由外部注入 SimulationEngine

    // 条纹绘制用低分辨率提升性能
    this.fringeRes = { width: 200, height: 200 };
    this.offCanvas = document.createElement('canvas');
    this.offCanvas.width = this.fringeRes.width;
    this.offCanvas.height = this.fringeRes.height;
    this.offCtx = this.offCanvas.getContext('2d');

    // 预计算径向距离表（优化性能）
    this._precomputeRadialDistances();
  }

  // ========== 预计算径向距离 ==========
  _precomputeRadialDistances() {
    const { width, height } = this.fringeRes;
    const cx = width / 2, cy = height / 2;
    this._radialDist = new Float32Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const dx = x - cx, dy = y - cy;
        this._radialDist[y * width + x] = Math.sqrt(dx * dx + dy * dy);
      }
    }
  }

  // ========== 绘制干涉条纹（等倾干涉同心圆环） ==========
  drawInterferenceFringes(phase, amplitude) {
    const ctx = this.offCtx;
    const { width, height } = this.fringeRes;
    const imageData = ctx.createImageData(width, height);
    const data = imageData.data;

    // 条纹参数
    const baseRadius = 28;            // 基础条纹间距
    const modulationDepth = amplitude * 0.6; // 调制深度
    const lambda = 520;               // 激光波长 (nm)

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const r = this._radialDist[y * width + x];

        // 等倾干涉：光程差 ∝ cos(θ)，小角度下 θ ∝ r
        // 使用 r² 近似（小角度下更准确）
        const delta = (r * r) / (baseRadius * baseRadius) * Math.PI * 8
                      + modulationDepth * Math.sin(phase);

        // cos² 强度分布
        const intensity = Math.cos(delta / 2) ** 2;

        // 颜色映射：激光绿色 (520nm)
        const pixelValue = Math.floor(intensity * 220 + 15);
        const green = pixelValue;
        const red = Math.floor(pixelValue * 0.3);
        const blue = Math.floor(pixelValue * 0.15);

        const idx = (y * width + x) * 4;
        data[idx] = red;
        data[idx + 1] = green;
        data[idx + 2] = blue;
        data[idx + 3] = 255;
      }
    }

    ctx.putImageData(imageData, 0, 0);

    // 放大到实际 Canvas 尺寸
    const displayCtx = this.fringeCtx;
    const displayW = this.fringeCanvas.width;
    const displayH = this.fringeCanvas.height;

    displayCtx.imageSmoothingEnabled = false;
    displayCtx.fillStyle = '#0a0a0a';
    displayCtx.fillRect(0, 0, displayW, displayH);
    displayCtx.drawImage(this.offCanvas, 0, 0, displayW, displayH);

    // 绘制中央十字准线
    displayCtx.strokeStyle = 'rgba(0, 212, 255, 0.3)';
    displayCtx.lineWidth = 1;
    displayCtx.setLineDash([5, 5]);
    displayCtx.beginPath();
    displayCtx.moveTo(displayW / 2, 0);
    displayCtx.lineTo(displayW / 2, displayH);
    displayCtx.moveTo(0, displayH / 2);
    displayCtx.lineTo(displayW, displayH / 2);
    displayCtx.stroke();
    displayCtx.setLineDash([]);

    // 标签
    displayCtx.fillStyle = '#00d4ff';
    displayCtx.font = '11px "Microsoft YaHei", sans-serif';
    displayCtx.textAlign = 'center';
    displayCtx.fillText('等倾干涉条纹', displayW / 2, displayH - 8);
  }

  // ========== 绘制示波器波形 ==========
  drawOscilloscope(time, frequency, amplitude, range) {
    const ctx = this.scopeCtx;
    const width = this.scopeCanvas.width;
    const height = this.scopeCanvas.height;

    // 暗色背景
    ctx.fillStyle = '#080c14';
    ctx.fillRect(0, 0, width, height);

    // 绘制网格
    this._drawGrid(ctx, width, height, range);

    // 获取仿真引擎的瞬时信号
    if (!this.simulation) return;

    // 绘制波形
    ctx.strokeStyle = '#00ff88';
    ctx.lineWidth = 2;
    ctx.shadowColor = 'rgba(0, 255, 136, 0.4)';
    ctx.shadowBlur = 6;
    ctx.beginPath();

    const samples = width;
    const displayPeriods = 3; // 显示 3 个周期
    const periodDuration = 1 / frequency;
    const totalTime = displayPeriods * periodDuration;

    for (let i = 0; i < samples; i++) {
      const t = time + (i / samples) * totalTime;
      const value = this.simulation.getInstantaneousSignal(t);
      const x = i;
      const y = height / 2 - (value / range) * (height * 0.4);
      const clampedY = Math.max(5, Math.min(height - 5, y));

      if (i === 0) ctx.moveTo(x, clampedY);
      else ctx.lineTo(x, clampedY);
    }

    ctx.stroke();
    ctx.shadowBlur = 0;

    // 绘制零线
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 6]);
    ctx.beginPath();
    ctx.moveTo(0, height / 2);
    ctx.lineTo(width, height / 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 标签
    ctx.fillStyle = '#00ff88';
    ctx.font = '10px "Microsoft YaHei", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`CH1  ${range.toFixed(1)}V/div`, 8, 14);
    ctx.textAlign = 'right';
    ctx.fillText(`${frequency} Hz`, width - 8, 14);
  }

  // ========== 绘制网格 ==========
  _drawGrid(ctx, width, height, range) {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
    ctx.lineWidth = 0.5;

    const divsX = 10;
    const divsY = 8;

    for (let i = 0; i <= divsX; i++) {
      const x = (width / divsX) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }

    for (let i = 0; i <= divsY; i++) {
      const y = (height / divsY) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  }

  // ========== 动画循环 ==========
  startAnimation() {
    const animate = (timestamp) => {
      if (!this.lastTime) this.lastTime = timestamp;
      const dt = (timestamp - this.lastTime) / 1000;
      this.lastTime = timestamp;

      // 更新仿真
      if (this.simulation) {
        this.simulation.update(dt);
        const state = this.simulation.getState();

        // 绘制干涉条纹
        if (state.inputAmplitude > 0) {
          this.drawInterferenceFringes(
            state.fringePhase,
            state.inputAmplitude
          );
        } else {
          this.drawInterferenceFringes(0, 0);
        }

        // 绘制示波器波形
        this.drawOscilloscope(
          state.elapsedTime,
          state.inputFrequency,
          state.inputAmplitude * 0.001 * this.simulation.getSensitivityK() * state.amplifierGain,
          state.scopeRange
        );
      }

      this.animationId = requestAnimationFrame(animate);
    };

    this.animationId = requestAnimationFrame(animate);
  }

  stopAnimation() {
    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
      this.animationId = null;
    }
    this.lastTime = 0;
  }

  // ========== 绑定仿真引擎 ==========
  bindSimulation(simulation) {
    this.simulation = simulation;
  }

  // ========== 初始绘制（静态画面） ==========
  drawStatic() {
    this.drawInterferenceFringes(0, 0);
    this.drawOscilloscope(0, 1000, 0, 1.0);
  }
}

window.VisualizationEngine = VisualizationEngine;