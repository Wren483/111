/**
 * 迈克尔逊干涉仪微弱电信号光电检测实验 - 仿真引擎
 * 负责数学模型、状态管理、噪声模拟、数据记录
 */
class SimulationEngine {
  constructor() {
    // ========== 初始状态 ==========
    this.state = {
      mode: 'calibration',        // 'calibration' | 'measurement'
      inputAmplitude: 5.0,        // mV (0-100)
      inputFrequency: 1000,       // Hz (100-10000)
      amplifierGain: 150,         // 150 | 300
      scopeRange: 1.0,            // V (示波器量程)
      noiseLevel: 0.0075,         // 噪声水平 (0.005 ~ 0.01)
      isRunning: false,
      isAutoRecording: false,
      elapsedTime: 0,             // 仿真时间 (s)
      fringePhase: 0,             // 干涉条纹相位
      lastOutput: 0,              // 最近一次输出值
      lastNoisyOutput: 0,         // 带噪声的输出值

      // 数据记录
      dataRecords: [],

      // 标定模式
      calibrationStep: 0,
      calibrationSignals: [10, 20, 40, 60, 80, 100],
      calibrationResults: [],

      // 反演模式
      unknownSignal: null,        // 未知信号幅值
      unknownSignalMeasured: false,
    };

    // 回调列表
    this._listeners = [];
  }

  // ========== 灵敏度 K 自动切换 ==========
  getSensitivityK() {
    const amp = this.state.inputAmplitude;
    if (amp <= 10) {
      return 0.0014; // 微弱区间
    } else {
      return 0.00115; // 大幅值区间
    }
  }

  // ========== 高斯噪声 (Box-Muller 变换) ==========
  generateGaussianNoise(mean = 0, sigma = 1) {
    let u1 = 0, u2 = 0;
    while (u1 === 0) u1 = Math.random();
    while (u2 === 0) u2 = Math.random();
    const gaussian = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return mean + gaussian * sigma;
  }

  // ========== 计算输出值 ==========
  computeOutput() {
    const K = this.getSensitivityK();
    const U_in = this.state.inputAmplitude; // mV
    const G = this.state.amplifierGain;

    // 理想输出
    const U_out_ideal = U_in * K * G;

    // 添加噪声
    const noiseSigma = U_out_ideal * this.state.noiseLevel;
    const noise = this.generateGaussianNoise(0, noiseSigma);
    const U_out_noisy = U_out_ideal + noise;

    this.state.lastOutput = U_out_ideal;
    this.state.lastNoisyOutput = U_out_noisy;

    return {
      ideal: U_out_ideal,
      noisy: U_out_noisy,
      noise: noise,
      K: K,
      U_in: U_in,
      G: G,
    };
  }

  // ========== 获取瞬时信号值（用于波形绘制） ==========
  getInstantaneousSignal(t) {
    const f = this.state.inputFrequency;
    const U_in = this.state.inputAmplitude;
    const K = this.getSensitivityK();
    const G = this.state.amplifierGain;
    const U_out_ideal = U_in * K * G;

    const signal = U_out_ideal * Math.sin(2 * Math.PI * f * t);
    const noiseSigma = (U_out_ideal * this.state.noiseLevel) / 3;
    const noise = this.generateGaussianNoise(0, noiseSigma);

    return signal + noise;
  }

  // ========== 更新仿真时间（每帧调用） ==========
  update(dt) {
    if (!this.state.isRunning) return;

    this.state.elapsedTime += dt;
    this.state.fringePhase += 2 * Math.PI * this.state.inputFrequency * dt;

    // 自动记录
    if (this.state.isAutoRecording) {
      this._autoRecordTimer = (this._autoRecordTimer || 0) + dt;
      if (this._autoRecordTimer >= 2.0) {
        this._autoRecordTimer = 0;
        this.recordData();
      }
    }
  }

  // ========== 数据记录 ==========
  recordData(note = '') {
    const result = this.computeOutput();
    const record = {
      id: this.state.dataRecords.length + 1,
      U_in: result.U_in,
      U_out: parseFloat(result.noisy.toFixed(4)),
      gain: result.G,
      K: result.K,
      note: note || (result.U_in <= 10 ? '微弱区间' : '大幅值区间'),
      timestamp: new Date().toISOString(),
    };
    this.state.dataRecords.push(record);
    this._notify('record', record);
    return record;
  }

  // ========== 批量记录（多次测量取平均） ==========
  recordBatch(count = 10) {
    const results = [];
    for (let i = 0; i < count; i++) {
      results.push(this.computeOutput().noisy);
    }
    const mean = results.reduce((a, b) => a + b, 0) / count;
    const stdDev = Math.sqrt(
      results.reduce((sum, v) => sum + (v - mean) ** 2, 0) / (count - 1)
    );
    return { mean, stdDev, samples: results };
  }

  // ========== 清空数据 ==========
  clearRecords() {
    this.state.dataRecords = [];
    this._notify('clear');
  }

  // ========== 导出 CSV ==========
  exportCSV() {
    const rows = this.state.dataRecords;
    let csv = '序号,输入电压U_in(mV),输出电压U_out(V),放大器增益,灵敏度K(V/mV),备注\n';
    rows.forEach(r => {
      csv += `${r.id},${r.U_in},${r.U_out},${r.gain},${r.K},${r.note}\n`;
    });
    return csv;
  }

  // ========== 线性回归 ==========
  linearRegression() {
    const records = this.state.dataRecords;
    if (records.length < 2) return null;

    const n = records.length;
    const sumX = records.reduce((s, r) => s + r.U_in, 0);
    const sumY = records.reduce((s, r) => s + r.U_out, 0);
    const sumXY = records.reduce((s, r) => s + r.U_in * r.U_out, 0);
    const sumX2 = records.reduce((s, r) => s + r.U_in * r.U_in, 0);

    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;

    // R²
    const yMean = sumY / n;
    const ssTot = records.reduce((s, r) => s + (r.U_out - yMean) ** 2, 0);
    const ssRes = records.reduce((s, r) => s + (r.U_out - (slope * r.U_in + intercept)) ** 2, 0);
    const rSquared = ssTot > 0 ? 1 - ssRes / ssTot : 0;

    // A类不确定度 (斜率的标准差)
    const residuals = records.map(r => r.U_out - (slope * r.U_in + intercept));
    const residualStd = Math.sqrt(residuals.reduce((s, v) => s + v * v, 0) / (n - 2));
    const slopeUncertainty = residualStd / Math.sqrt(records.reduce((s, r) => s + (r.U_in - sumX / n) ** 2, 0));

    return {
      slope,
      intercept,
      rSquared,
      slopeUncertainty,
      formula: `U_out = ${slope.toFixed(6)} × U_in ${intercept >= 0 ? '+' : ''} ${intercept.toFixed(4)}`,
    };
  }

  // ========== 不确定度分析 ==========
  calculateUncertainty() {
    const reg = this.linearRegression();
    if (!reg) return null;

    // A类不确定度
    const uA = reg.slopeUncertainty;

    // B类不确定度（示波器误差 ±0.005V）
    const uB_scope = 0.005;
    const uB = uB_scope / Math.sqrt(3);

    // 合成不确定度
    const uC = Math.sqrt(uA * uA + uB * uB);

    return { uA, uB, uC, formula: `u_c = √(u_A² + u_B²) = ${uC.toFixed(6)} V/mV` };
  }

  // ========== 标定模式 ==========
  getCalibrationSignals() {
    return this.state.calibrationSignals;
  }

  getCurrentCalibrationSignal() {
    return this.state.calibrationSignals[this.state.calibrationStep] || null;
  }

  recordCalibrationPoint() {
    const signal = this.getCurrentCalibrationSignal();
    if (signal === null) return null;

    const result = this.computeOutput();
    const point = {
      step: this.state.calibrationStep + 1,
      U_in: signal,
      U_out: parseFloat(result.noisy.toFixed(4)),
      K_computed: parseFloat((result.noisy / (signal * this.state.amplifierGain)).toFixed(6)),
    };
    this.state.calibrationResults.push(point);
    this.state.calibrationStep++;
    this._notify('calibration', point);
    return point;
  }

  finishCalibration() {
    const results = this.state.calibrationResults;
    if (results.length === 0) return null;

    const sumK = results.reduce((s, r) => s + r.K_computed, 0);
    const avgK = sumK / results.length;
    const K_variance = results.reduce((s, r) => s + (r.K_computed - avgK) ** 2, 0) / (results.length - 1);
    const K_std = Math.sqrt(K_variance);

    return {
      K_calibrated: parseFloat(avgK.toFixed(6)),
      K_uncertainty: parseFloat(K_std.toFixed(6)),
      points: results,
    };
  }

  resetCalibration() {
    this.state.calibrationStep = 0;
    this.state.calibrationResults = [];
    this._notify('calibration-reset');
  }

  // ========== 反演模式 ==========
  generateUnknownSignal() {
    // 生成 1-100 mV 的随机信号，保留一位小数
    const signal = parseFloat((Math.random() * 99 + 1).toFixed(1));
    this.state.unknownSignal = signal;
    this.state.unknownSignalMeasured = false;
    this._notify('unknown-generated', signal);
    return signal;
  }

  verifyUnknownSignal(userGuess) {
    if (this.state.unknownSignal === null) return null;

    const real = this.state.unknownSignal;
    const error = Math.abs(userGuess - real);
    const relativeError = (error / real) * 100;

    let rating;
    if (relativeError < 2) rating = '优秀';
    else if (relativeError < 5) rating = '良好';
    else if (relativeError < 10) rating = '合格';
    else rating = '需改进';

    this.state.unknownSignalMeasured = true;

    return {
      real,
      guess: userGuess,
      error,
      relativeError: parseFloat(relativeError.toFixed(2)),
      rating,
    };
  }

  // ========== 设置参数 ==========
  setParam(key, value) {
    if (key in this.state) {
      this.state[key] = value;
      this._notify('param-change', { key, value });
    }
  }

  setMode(mode) {
    if (mode === 'calibration' || mode === 'measurement') {
      this.state.mode = mode;
      this._notify('mode-change', mode);
    }
  }

  toggleRunning() {
    this.state.isRunning = !this.state.isRunning;
    this._notify('running-change', this.state.isRunning);
  }

  // ========== 事件监听 ==========
  on(event, callback) {
    this._listeners.push({ event, callback });
  }

  _notify(event, data) {
    this._listeners
      .filter(l => l.event === event || l.event === '*')
      .forEach(l => l.callback(data, event));
  }

  // ========== 序列化/反序列化状态 ==========
  getState() {
    return { ...this.state };
  }
}

// 导出为全局变量
window.SimulationEngine = SimulationEngine;