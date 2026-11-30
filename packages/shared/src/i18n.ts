import { displayStatus, type DisplayStatus, type Grade, type LockSummary } from './report';
import type { ResultSource, TestResult, TestStatus } from './result';
import type { TestGroup } from './tests';

/**
 * Report wording in Thai (default) and English. The app, the PDF and the public report page
 * read the same text so a result reads the same everywhere.
 */
export type Language = 'th' | 'en';
type Text = { th: string; en: string };

export const STATUS_TEXT: Record<TestStatus, Text> = {
  PASS: { th: 'ผ่าน', en: 'Pass' },
  WARNING: { th: 'ควรตรวจซ้ำ', en: 'Warning' },
  FAIL: { th: 'ไม่ผ่าน', en: 'Fail' },
  NOT_TESTED: { th: 'ไม่ได้ตรวจ', en: 'Not tested' },
  NOT_SUPPORTED: { th: 'ไม่มีในรุ่นนี้', en: 'Not supported' },
  INCONCLUSIVE: { th: 'สรุปไม่ได้', en: 'Inconclusive' },
};

/** Shown instead of INCONCLUSIVE when the value was measured but has nothing to compare with. */
export const REFERENCE_ONLY_TEXT: Text = { th: 'ยังไม่มีค่าอ้างอิง', en: 'No reference yet' };

/** Shown instead of INCONCLUSIVE when lock or tampering signals were looked for and none found. */
export const NO_SIGNAL_TEXT: Text = { th: 'ไม่พบสัญญาณ', en: 'None found' };

export const DISPLAY_STATUS_TEXT: Record<DisplayStatus, Text> = {
  ...STATUS_TEXT,
  REFERENCE_ONLY: REFERENCE_ONLY_TEXT,
  NO_SIGNAL: NO_SIGNAL_TEXT,
};

/** The word shown next to a result, in the app, the PDF and the web page alike. */
export function statusLabel(result: TestResult, language: Language): string {
  return DISPLAY_STATUS_TEXT[displayStatus(result)][language];
}

export const SOURCE_TEXT: Record<ResultSource, Text> = {
  AUTOMATIC: { th: 'แอพวัดเอง', en: 'Automatic' },
  INTERACTIVE: { th: 'ผู้ใช้ทำ แอพตรวจจับ', en: 'Interactive' },
  USER_CONFIRMED: { th: 'ผู้ใช้ยืนยัน', en: 'User confirmed' },
  AI_ASSESSED: { th: 'AI ประเมินจากภาพ', en: 'AI assessed' },
  SCREENSHOT: { th: 'จากสกรีนช็อต', en: 'Screenshot' },
  THIRD_PARTY: { th: 'ผู้ให้บริการภายนอก', en: 'Third party' },
};

export const GROUP_TEXT: Record<TestGroup, Text> = {
  identity: { th: 'ตัวเครื่องและระบบ', en: 'Device and system' },
  performance: { th: 'ประสิทธิภาพและหน่วยความจำ', en: 'Performance and memory' },
  display: { th: 'หน้าจอและการสัมผัส', en: 'Display and touch' },
  battery: { th: 'แบตเตอรี่และการชาร์จ', en: 'Battery and charging' },
  connectivity: { th: 'การเชื่อมต่อ', en: 'Connectivity' },
  audio: { th: 'เสียงและการสั่น', en: 'Audio and vibration' },
  sensors: { th: 'เซ็นเซอร์', en: 'Sensors' },
  controls: { th: 'ปุ่มและการยืนยันตัวตน', en: 'Buttons and biometrics' },
  camera: { th: 'กล้องและไฟฉาย', en: 'Cameras and flashlight' },
  locks: { th: 'ล็อกและกรรมสิทธิ์', en: 'Locks and ownership' },
};

export const GRADE_TEXT: Record<Grade, Text> = {
  A: { th: 'สภาพดีมาก ไม่พบปัญหาในรายการที่ตรวจ', en: 'Very good: no issues in the items tested' },
  B: { th: 'สภาพดี มีข้อควรตรวจซ้ำเล็กน้อย', en: 'Good, a few items to recheck' },
  C: { th: 'มีปัญหาบางจุด', en: 'Some problems found' },
  D: { th: 'พบปัญหาหลายจุด', en: 'Several problems found' },
};

export const LOCK_SUMMARY_TEXT: Record<LockSummary, Text> = {
  ready: { th: 'พร้อมส่งมอบ', en: 'Ready to hand over' },
  partial: { th: 'ผู้ตรวจยืนยันแล้ว ยังไม่ได้เช็คด้วย IMEI', en: 'Confirmed by the inspector; not checked by IMEI' },
  not_ready: { th: 'ยังไม่พร้อมส่งมอบ พบสัญญาณล็อก', en: 'Not ready: lock signals found' },
  incomplete: { th: 'ยังตรวจไม่ครบ', en: 'Not fully checked' },
};

/** One sentence under the lock summary saying what it means and what to do next. */
export const LOCK_SUMMARY_DETAIL: Record<LockSummary, Text> = {
  ready: {
    th: 'ผู้ตรวจยืนยันว่าออกจากบัญชีแล้ว และผู้ให้บริการ IMEI ไม่พบล็อก',
    en: 'The inspector confirmed the accounts are removed and the IMEI provider found no lock.',
  },
  partial: {
    th: 'ผู้ตรวจยืนยันว่าออกจากบัญชีในเครื่องแล้ว แอพไม่พบสัญญาณล็อก แต่ยังไม่ได้เช็ค blacklist และล็อกจากผู้ให้บริการด้วย IMEI',
    en: 'The inspector confirmed the accounts are removed and no lock signal was found, but blacklist and provider locks were not checked by IMEI.',
  },
  not_ready: {
    th: 'แอพพบสิ่งที่ทำให้ผู้อื่นล็อกหรือล้างเครื่องนี้ได้ ดูรายการด้านล่างและให้เจ้าของปลดออกก่อนรับเครื่อง',
    en: 'Something on this phone lets someone else lock or erase it. See the items below and have the owner remove them first.',
  },
  incomplete: {
    th: 'แอพไม่พบสัญญาณล็อก แต่ล็อกหลายแบบมองไม่เห็นจากแอพ ให้ตรวจบัญชีในเครื่องและเช็คด้วย IMEI ก่อนรับเครื่อง',
    en: 'No lock signal was found, but many locks are invisible to an app. Check the accounts on the phone and the IMEI before accepting it.',
  },
};

type TestText = { name: Text; how: Text };

export const TEST_TEXT: Record<string, TestText> = {
  device_identity: {
    name: { th: 'ตัวตนเครื่อง', en: 'Device identity' },
    how: { th: 'อ่านยี่ห้อ รุ่น และชิปจากระบบปฏิบัติการ', en: 'Reads brand, model and chip from the operating system.' },
  },
  os: {
    name: { th: 'ระบบปฏิบัติการ', en: 'Operating system' },
    how: { th: 'อ่านเวอร์ชันและวันที่ security patch แล้วดูว่าเก่ากว่า 1 ปีหรือไม่', en: 'Reads the version and security patch date and checks whether it is over a year old.' },
  },
  device_integrity: {
    name: { th: 'การดัดแปลงซอฟต์แวร์', en: 'Software integrity' },
    how: { th: 'หาร่องรอย root, bootloader ที่ปลดล็อก และเครื่องมือดักโค้ด', en: 'Looks for root, an unlocked bootloader and hooking tools.' },
  },
  cpu: {
    name: { th: 'CPU', en: 'CPU' },
    how: { th: 'ให้ทุกคอร์คำนวณงานชุดเดียวกันแล้วเทียบคำตอบกับค่าที่ถูกต้อง', en: 'Every core runs the same workload; each answer must match the known result.' },
  },
  cpu_benchmark: {
    name: { th: 'ความเร็ว CPU', en: 'CPU benchmark' },
    how: { th: 'จับเวลางานคำนวณคงที่ ทั้งแบบคอร์เดียวและทุกคอร์', en: 'Times a fixed workload on one core and on all cores.' },
  },
  memory: {
    name: { th: 'หน่วยความจำ (RAM)', en: 'Memory (RAM)' },
    how: { th: 'อ่านขนาด RAM แล้วเขียนรูปแบบข้อมูล 64 MB และอ่านกลับมาเทียบ', en: 'Reads the RAM size, writes a 64 MB pattern and reads it back.' },
  },
  storage: {
    name: { th: 'ความจุ', en: 'Storage' },
    how: { th: 'อ่านความจุรวมและที่ว่าง', en: 'Reads total and free storage.' },
  },
  storage_read_write: {
    name: { th: 'อ่านเขียนที่เก็บข้อมูล', en: 'Storage read and write' },
    how: { th: 'เขียนไฟล์ 32 MB ลงหน่วยความจำ อ่านกลับมาเทียบทุกไบต์ แล้วลบทิ้ง', en: 'Writes a 32 MB file, reads it back byte by byte, then deletes it.' },
  },
  display_spec: {
    name: { th: 'สเปคหน้าจอ', en: 'Display specification' },
    how: { th: 'อ่านความละเอียด refresh rate และ HDR ที่จอรายงาน', en: 'Reads resolution, refresh rates and HDR modes the panel reports.' },
  },
  display_panel: {
    name: { th: 'สีและจุดบนจอ', en: 'Display panel' },
    how: { th: 'แสดงสีเต็มจอ 6 สี แล้วให้ผู้ใช้ตอบว่าเห็นจุด เส้น หรือรอยด่างหรือไม่', en: 'Shows six full-screen colours; the user reports dots, lines or blotches.' },
  },
  touchscreen: {
    name: { th: 'จอสัมผัส', en: 'Touchscreen' },
    how: { th: 'ระบายช่องให้เต็มจอเพื่อหาโซนที่แตะไม่ติด และวางหลายนิ้วพร้อมกัน', en: 'The user paints every cell to find dead zones, then places several fingers.' },
  },
  ghost_touch: {
    name: { th: 'สัมผัสผี', en: 'Ghost touch' },
    how: { th: 'นับการแตะที่เกิดขึ้นเองระหว่างวางเครื่องไว้เฉย ๆ', en: 'Counts touches that appear while nobody touches the phone.' },
  },
  battery: {
    name: { th: 'แบตเตอรี่', en: 'Battery' },
    how: { th: 'อ่านสุขภาพ อุณหภูมิ แรงดัน รอบชาร์จ และประมาณความจุจริงจากตัววัดประจุ', en: 'Reads health, temperature, voltage, cycles, and estimates capacity from the fuel gauge.' },
  },
  charging_port: {
    name: { th: 'ช่องชาร์จ', en: 'Charging port' },
    how: { th: 'เสียบสายชาร์จแล้วดูว่าระบบเห็นการชาร์จ', en: 'Plug in a cable; the system must report charging.' },
  },
  wireless_charging: {
    name: { th: 'ชาร์จไร้สาย', en: 'Wireless charging' },
    how: { th: 'วางบนแท่นชาร์จไร้สายแล้วดูว่าระบบรายงานการชาร์จแบบไร้สาย', en: 'Place on a wireless charger; the system must report wireless charging.' },
  },
  wifi: {
    name: { th: 'Wi-Fi', en: 'Wi-Fi' },
    how: { th: 'ส่ง request ผ่าน Wi-Fi ไปยัง server ของเราและจับเวลา หรือนับสัญญาณ Wi-Fi รอบตัว', en: 'Sends a request over Wi-Fi to our server and times it, or counts nearby networks.' },
  },
  mobile_network: {
    name: { th: 'เครือข่ายมือถือ', en: 'Mobile network' },
    how: { th: 'อ่านสถานะซิมและสัญญาณ แล้วบังคับส่ง request ผ่านเครือข่ายมือถือ', en: 'Reads SIM and signal, then forces a request over the cellular network.' },
  },
  bluetooth: {
    name: { th: 'Bluetooth', en: 'Bluetooth' },
    how: { th: 'สแกน Bluetooth 5 วินาทีแล้วนับอุปกรณ์รอบตัว', en: 'Scans for 5 seconds and counts nearby devices.' },
  },
  location: {
    name: { th: 'GPS', en: 'GPS' },
    how: { th: 'นับดาวเทียมที่รับได้และความแรงสัญญาณ แอพไม่บันทึกพิกัด', en: 'Counts satellites received and their signal strength. No coordinates are kept.' },
  },
  nfc: {
    name: { th: 'NFC', en: 'NFC' },
    how: { th: 'แตะบัตรหรือแท็ก NFC ที่ด้านหลังเครื่อง', en: 'Tap an NFC card or tag on the back of the phone.' },
  },
  speaker: {
    name: { th: 'ลำโพง', en: 'Speaker' },
    how: { th: 'เล่นเสียงกวาดความถี่และโทนเดี่ยว อัดด้วยไมค์พร้อมกัน แล้ววัดการได้ยิน SNR รายย่านความถี่ และความเพี้ยน', en: 'Plays a sweep and a tone while recording, then measures detection, SNR per band and distortion.' },
  },
  earpiece: {
    name: { th: 'ลำโพงสนทนา', en: 'Earpiece' },
    how: { th: 'เล่นเสียงทางลำโพงที่ใช้คุยโทรศัพท์แล้ววัดด้วยไมค์ ถ้าวัดไม่ได้ให้ผู้ใช้ฟังแล้วนับเสียง', en: 'Plays through the call earpiece and measures it; if that fails the user listens and counts beeps.' },
  },
  microphone: {
    name: { th: 'ไมโครโฟน', en: 'Microphones' },
    how: { th: 'เทียบเสียงที่ไมค์แต่ละตัวได้ยินระหว่างทดสอบลำโพง', en: 'Compares what each microphone heard during the speaker test.' },
  },
  vibration: {
    name: { th: 'ระบบสั่น', en: 'Vibration' },
    how: { th: 'สั่นเป็นจังหวะ แล้ววัดด้วยไมค์และ accelerometer', en: 'Vibrates in a pattern and measures it with the microphone and accelerometer.' },
  },
  accelerometer: {
    name: { th: 'Accelerometer', en: 'Accelerometer' },
    how: { th: 'ขณะวางนิ่ง แรงโน้มถ่วงที่วัดได้ต้องใกล้ 9.81 m/s²', en: 'At rest, measured gravity must be close to 9.81 m/s².' },
  },
  gyroscope: {
    name: { th: 'Gyroscope', en: 'Gyroscope' },
    how: { th: 'หมุนเครื่อง แล้วดูว่าการหมุนที่ gyro วัดได้ตรงกับทิศแรงโน้มถ่วงที่ accelerometer วัด', en: 'While rotating, the measured rotation must explain how the accelerometer saw gravity move.' },
  },
  magnetometer: {
    name: { th: 'เข็มทิศ', en: 'Compass' },
    how: { th: 'วัดความแรงสนามแม่เหล็กโลก และดูว่าทิศเปลี่ยนตามการหมุน', en: 'Measures the Earth’s field and checks that it turns with the phone.' },
  },
  barometer: {
    name: { th: 'Barometer', en: 'Barometer' },
    how: { th: 'ความกดอากาศต้องอยู่ในช่วงปกติและไม่ค้าง', en: 'Air pressure must be in the normal range and not stuck.' },
  },
  proximity: {
    name: { th: 'เซ็นเซอร์ระยะใกล้', en: 'Proximity sensor' },
    how: { th: 'เอามือบังด้านบนของจอ ค่าต้องเปลี่ยนเป็นใกล้แล้วกลับเป็นไกล', en: 'Cover the top of the screen; it must switch to near and back.' },
  },
  light_sensor: {
    name: { th: 'เซ็นเซอร์แสง', en: 'Light sensor' },
    how: { th: 'เอามือบังด้านบนของจอ ความสว่างที่วัดได้ต้องลดลง', en: 'Cover the top of the screen; measured light must drop.' },
  },
  volume_buttons: {
    name: { th: 'ปุ่มปรับเสียง', en: 'Volume buttons' },
    how: { th: 'กดปุ่มเพิ่มและลดเสียง แอพต้องจับการกดได้', en: 'Press volume up and down; the app must detect each press.' },
  },
  power_button: {
    name: { th: 'ปุ่มเปิดปิดจอ', en: 'Power button' },
    how: { th: 'กดปุ่มเพื่อปิดจอแล้วเปิดอีกครั้ง แอพต้องเห็นจอดับและติด', en: 'Press to turn the screen off and on; the app must see both.' },
  },
  silent_switch: {
    name: { th: 'สวิตช์ปิดเสียง', en: 'Silent switch' },
    how: { th: 'สับสวิตช์แล้วให้ผู้ใช้ยืนยัน', en: 'Flip the switch; the user confirms.' },
  },
  biometric: {
    name: { th: 'สแกนนิ้วหรือใบหน้า', en: 'Biometrics' },
    how: { th: 'สแกนนิ้วหรือใบหน้าที่ลงทะเบียนไว้ ระบบต้องยืนยันตัวตนสำเร็จ', en: 'Scan an enrolled finger or face; the system must accept it.' },
  },
  camera_lens: {
    name: { th: 'กล้อง', en: 'Camera' },
    how: {
      th: 'เปิดทีละเลนส์ ตรวจว่ามีภาพ ภาพไม่ค้าง คมพอ โฟกัสปรับได้ แล้วถ่ายพื้นเรียบขณะขยับเครื่องเพื่อหาจุดมืดที่อยู่กับที่ ภาพไม่ถูกบันทึก',
      en: 'Opens each lens and checks for live frames, sharpness and focus, then shoots a plain surface while the phone moves to find dark spots that stay put. No image is kept.',
    },
  },
  flashlight: {
    name: { th: 'ไฟฉาย', en: 'Flashlight' },
    how: { th: 'ล็อกค่าแสงของกล้องหลัง แล้ววัดความสว่างตอนเปิดและปิดไฟฉาย', en: 'Locks the back camera’s exposure and compares brightness with the torch on and off.' },
  },
  lock_signals: {
    name: { th: 'สัญญาณล็อกบนเครื่อง', en: 'Lock signals on the device' },
    how: { th: 'หาแอพผู้ดูแลเครื่อง device owner ข้อจำกัดห้ามรีเซ็ต และแอพของผู้ให้สินเชื่อ', en: 'Looks for device admins, a device owner, reset restrictions and lender apps.' },
  },
  lock_finance: {
    name: { th: 'ล็อกผ่อนและล็อกจากผู้ให้สินเชื่อ', en: 'Installment and lender locks' },
    how: {
      th: 'หา Samsung Knox Guard, Android Device Lock และแอพล็อกเครื่องของร้านผ่อนที่รู้จัก ว่าติดตั้งหรือมีสิทธิ์ควบคุมเครื่องอยู่หรือไม่',
      en: 'Looks for Samsung Knox Guard, Android Device Lock and known financing lock apps that are installed or control the phone.',
    },
  },
  lock_management: {
    name: { th: 'การควบคุมโดยองค์กร (MDM)', en: 'Organisation management (MDM)' },
    how: {
      th: 'หา device owner, work profile, แอพที่มีสิทธิ์ผู้ดูแลเครื่อง และข้อจำกัด เช่น ห้ามรีเซ็ตเครื่อง',
      en: 'Looks for a device owner, a work profile, device admin apps and restrictions such as a blocked factory reset.',
    },
  },
  lock_sim: {
    name: { th: 'ล็อกเครือข่าย (ซิม)', en: 'Carrier (SIM) lock' },
    how: {
      th: 'อ่านสถานะซิมจากระบบ ระบบจะบอกว่าติดล็อกก็ต่อเมื่อใส่ซิมของค่ายอื่นแล้วถูกปฏิเสธ',
      en: 'Reads the SIM state. The system only reports a lock when a SIM of another carrier is refused.',
    },
  },
  lock_account: {
    name: { th: 'บัญชีในเครื่อง (ผู้ตรวจยืนยัน)', en: 'Accounts on the phone (inspector check)' },
    how: {
      th: 'ผู้ตรวจเปิดหน้าบัญชีใน Settings แล้วยืนยันว่าออกจากบัญชี Google และบัญชีของผู้ผลิตแล้ว แอพไม่อ่านรายชื่อบัญชีและไม่ขอรหัสผ่าน',
      en: 'The inspector opens the accounts page in Settings and confirms the Google and manufacturer accounts are removed. The app reads no account and asks for no password.',
    },
  },
  imei_lock_check: {
    name: { th: 'เช็ค blacklist และล็อกด้วย IMEI', en: 'IMEI blacklist and lock check' },
    how: { th: 'ส่ง IMEI ให้ผู้ให้บริการภายนอกเช็ค Find My, MDM, Knox Guard และ blacklist', en: 'Sends the IMEI to an outside provider for Find My, MDM, Knox Guard and blacklist status.' },
  },
};

export const REASON_TEXT: Record<string, Text> = {
  no_reference: { th: 'ยังไม่มีค่าอ้างอิงของรุ่นนี้ จึงแสดงเฉพาะค่าที่วัดได้', en: 'No reference for this model yet; raw values only.' },
  spec_not_compared: { th: 'ยังไม่ได้เทียบกับสเปคของรุ่น', en: 'Not compared with the model’s specification yet.' },
  skipped: { th: 'ข้ามรายการนี้', en: 'Skipped.' },
  permission_denied: { th: 'ไม่ได้รับอนุญาตให้ใช้ส่วนนี้', en: 'Permission was denied.' },
  unsupported_by_device: { th: 'เครื่องนี้ไม่มีฮาร์ดแวร์ส่วนนี้', en: 'This device does not have this hardware.' },
  probe_error: { th: 'วัดค่าไม่สำเร็จ', en: 'The measurement did not complete.' },
  emulator: { th: 'เป็นเครื่องจำลอง ค่าที่วัดได้ไม่ใช่ฮาร์ดแวร์จริง', en: 'Emulator: readings are not real hardware.' },
  security_patch_old: { th: 'security patch เก่ากว่า 1 ปี', en: 'Security patch is over a year old.' },
  non_release_build: { th: 'ไม่ใช่ซอฟต์แวร์รุ่นขายจริง', en: 'Not a retail software build.' },
  root_found: { th: 'พบร่องรอยการ root', en: 'Root traces found.' },
  hook_found: { th: 'พบเครื่องมือดักโค้ด', en: 'Hooking tools found.' },
  test_keys: { th: 'ซอฟต์แวร์เซ็นด้วยกุญแจทดสอบ', en: 'Software signed with test keys.' },
  bootloader_unlocked: { th: 'bootloader ถูกปลดล็อก', en: 'Bootloader is unlocked.' },
  verified_boot_not_green: { th: 'Verified Boot ไม่ใช่สถานะปกติ', en: 'Verified Boot is not in its normal state.' },
  attestation_not_available: { th: 'ไม่พบร่องรอยการดัดแปลง แต่ยังไม่ได้ยืนยันด้วย attestation ของระบบ', en: 'No tampering found, but not yet confirmed by system attestation.' },
  developer_options_on: { th: 'เปิดตัวเลือกสำหรับนักพัฒนาอยู่', en: 'Developer options are on.' },
  adb_enabled: { th: 'เปิด USB debugging อยู่', en: 'USB debugging is on.' },
  checksum_mismatch: { th: 'บางคอร์คำนวณผิด', en: 'Some cores computed wrong results.' },
  memory_pattern_mismatch: { th: 'ข้อมูลที่อ่านกลับจาก RAM ไม่ตรงกับที่เขียน', en: 'Data read back from RAM did not match.' },
  storage_almost_full: { th: 'พื้นที่ว่างเหลือน้อย', en: 'Storage is almost full.' },
  storage_data_mismatch: { th: 'ข้อมูลที่อ่านกลับไม่ตรงกับที่เขียน', en: 'Data read back did not match what was written.' },
  insufficient_space: { th: 'พื้นที่ว่างไม่พอสำหรับการทดสอบ', en: 'Not enough free space to test.' },
  battery_health_bad: { th: 'ระบบรายงานว่าแบตเตอรี่เสีย', en: 'The system reports a failed battery.' },
  battery_cold: { th: 'แบตเย็นเกินไปจะวัดได้ ลองใหม่ที่อุณหภูมิห้อง', en: 'Battery too cold to judge; retry at room temperature.' },
  battery_hot: { th: 'แบตร้อนกว่า 45°C', en: 'Battery is above 45°C.' },
  battery_voltage_odd: { th: 'แรงดันแบตผิดปกติ', en: 'Battery voltage is unusual.' },
  battery_health_unknown: { th: 'ระบบไม่รายงานสุขภาพแบต', en: 'The system does not report battery health.' },
  capacity_low_estimate: { th: 'ความจุโดยประมาณต่ำกว่า 80% ของที่ระบุ', en: 'Estimated capacity is below 80% of design.' },
  capacity_unknown: { th: 'ประมาณความจุจริงไม่ได้ (ต้องมีแบตอย่างน้อย 30% และเครื่องต้องรายงานค่าประจุ)', en: 'Capacity could not be estimated (needs 30% charge and a reporting fuel gauge).' },
  ios_no_battery_health: { th: 'iPhone ไม่เปิดให้แอพอ่านสุขภาพแบต ต้องใช้สกรีนช็อตหน้า Battery Health', en: 'iOS does not expose battery health; use a Battery Health screenshot.' },
  wifi_off: { th: 'ปิด Wi-Fi อยู่', en: 'Wi-Fi is off.' },
  wifi_not_connected: { th: 'ไม่ได้เชื่อมต่อ Wi-Fi', en: 'Not connected to Wi-Fi.' },
  internet_unreachable: { th: 'เชื่อมต่อ Wi-Fi ได้แต่ออกอินเทอร์เน็ตไม่ได้', en: 'Connected, but the internet was unreachable.' },
  no_access_points: { th: 'ไม่พบ Wi-Fi รอบตัว หรือไม่ได้รับอนุญาตให้สแกน', en: 'No networks found, or scanning was not allowed.' },
  no_sim: { th: 'ไม่ได้ใส่ซิม', en: 'No SIM card.' },
  sim_locked: { th: 'ซิมติด PIN หรือถูกล็อก', en: 'SIM is PIN-locked.' },
  no_service: { th: 'ไม่มีสัญญาณเครือข่าย', en: 'No network service.' },
  data_not_tested: { th: 'มีสัญญาณ แต่ส่งข้อมูลผ่านเครือข่ายมือถือไม่สำเร็จ (อาจปิดข้อมูลมือถือ)', en: 'Signal present, but data over cellular failed (mobile data may be off).' },
  bluetooth_off: { th: 'ปิด Bluetooth อยู่', en: 'Bluetooth is off.' },
  no_devices_nearby: { th: 'ไม่พบอุปกรณ์ Bluetooth รอบตัว', en: 'No Bluetooth devices nearby.' },
  location_off: { th: 'ปิดบริการตำแหน่งอยู่', en: 'Location services are off.' },
  indoors_weak_signal: { th: 'รับดาวเทียมได้น้อย น่าจะอยู่ในอาคาร ลองตรวจซ้ำกลางแจ้ง', en: 'Few satellites; probably indoors. Retry outdoors.' },
  gnss_not_observable: { th: 'ระบบไม่บอกจำนวนดาวเทียม จึงแยกไม่ได้ว่าตำแหน่งมาจาก GPS', en: 'Satellites are not visible to apps; the fix may not come from GPS.' },
  nfc_off: { th: 'ปิด NFC อยู่', en: 'NFC is off.' },
  tag_not_tapped: { th: 'ยังไม่ได้แตะบัตร NFC', en: 'No NFC card was tapped.' },
  tag_not_read: { th: 'แตะแล้วแต่อ่านบัตรไม่ได้', en: 'A card was tapped but not read.' },
  external_audio_connected: { th: 'มีหูฟังหรือลำโพงภายนอกต่ออยู่', en: 'Headphones or an external speaker are connected.' },
  room_too_noisy: { th: 'เสียงรอบข้างดังเกินไป', en: 'The room is too noisy.' },
  signal_not_detected: { th: 'ไมค์ไม่ได้ยินเสียงทดสอบ', en: 'The microphones did not hear the test sound.' },
  low_snr: { th: 'เสียงเบากว่าปกติเมื่อเทียบกับเสียงรอบข้าง', en: 'Quieter than expected against the background.' },
  weak_band: { th: 'บางย่านความถี่เบามาก', en: 'Some frequency bands are very weak.' },
  high_distortion: { th: 'เสียงแตกหรือเพี้ยน', en: 'Distorted sound.' },
  user_counted_correctly: { th: 'ผู้ใช้ได้ยินและนับเสียงได้ถูกต้อง', en: 'The user heard and counted correctly.' },
  user_counted_wrong: { th: 'ผู้ใช้นับไม่ถูก อาจไม่ได้ยินเสียง', en: 'The user counted wrong; the sound may be missing.' },
  earpiece_not_measurable: { th: 'ไมค์วัดเสียงลำโพงสนทนาไม่ได้ ต้องให้ผู้ใช้ฟัง', en: 'Microphones cannot measure the earpiece; the user must listen.' },
  mic_weak: { th: 'ไมค์บางตัวรับเสียงเบากว่าตัวอื่นมาก', en: 'One microphone is much weaker than the others.' },
  single_mic_only: { th: 'ระบบเปิดให้วัดได้เพียงไมค์เดียว', en: 'The system exposes only one microphone.' },
  speaker_mic_ambiguous: { th: 'แยกไม่ได้ว่าลำโพงหรือไมค์เสีย ต้องทดสอบด้วยการพูด', en: 'Cannot tell speaker from microphone; needs the speaking test.' },
  speech_detected: { th: 'ไมค์รับเสียงพูดได้', en: 'The microphones picked up speech.' },
  speech_not_detected: { th: 'ไมค์ไม่รับเสียงพูด', en: 'No speech was picked up.' },
  no_vibrator: { th: 'เครื่องนี้ไม่มีมอเตอร์สั่น', en: 'No vibration motor.' },
  vibration_not_detected: { th: 'วัดการสั่นไม่ได้', en: 'No vibration was measured.' },
  no_flash: { th: 'เครื่องนี้ไม่มีไฟฉาย', en: 'No flashlight.' },
  camera_busy: { th: 'กล้องถูกแอพอื่นใช้อยู่', en: 'The camera is in use by another app.' },
  scene_too_bright: { th: 'สว่างเกินไปจนวัดผลไฟฉายไม่ได้', en: 'Too bright to measure the torch.' },
  torch_not_detected: { th: 'ไม่เห็นแสงไฟฉายในภาพ', en: 'No torch light seen in the image.' },
  user_saw_light: { th: 'ผู้ใช้เห็นไฟฉายติด', en: 'The user saw the torch light up.' },
  user_saw_no_light: { th: 'ผู้ใช้ไม่เห็นไฟฉายติด', en: 'The user saw no light.' },
  sensor_missing: { th: 'เครื่องนี้ไม่มีเซ็นเซอร์นี้', en: 'This sensor is not present.' },
  sensor_no_data: { th: 'เซ็นเซอร์ไม่ส่งค่า', en: 'The sensor sent no data.' },
  sensor_frozen: { th: 'ค่าจากเซ็นเซอร์ค้าง ไม่เปลี่ยนเลย', en: 'The sensor value is stuck.' },
  gravity_off: { th: 'แรงโน้มถ่วงที่วัดได้คลาดจาก 9.81 m/s²', en: 'Measured gravity is off from 9.81 m/s².' },
  moved_during_test: { th: 'เครื่องขยับระหว่างวัด', en: 'The phone moved during the measurement.' },
  gyro_drift: { th: 'gyro อ่านค่าหมุนทั้งที่เครื่องนิ่ง', en: 'The gyroscope reports rotation at rest.' },
  field_out_of_range: { th: 'สนามแม่เหล็กผิดปกติ อาจมีโลหะหรือแม่เหล็กใกล้ ๆ', en: 'Unusual magnetic field; metal or magnets may be nearby.' },
  pressure_out_of_range: { th: 'ความกดอากาศอยู่นอกช่วงปกติ', en: 'Pressure is outside the normal range.' },
  motion_test_not_done: { th: 'ยังไม่ได้ทดสอบโดยหมุนเครื่อง', en: 'The rotation test was not done.' },
  not_enough_motion: { th: 'หมุนเครื่องน้อยเกินไป', en: 'Not enough rotation.' },
  motion_inconsistent: { th: 'การหมุนที่วัดได้ไม่ตรงกับทิศแรงโน้มถ่วง ลองตรวจซ้ำโดยถือเครื่องตั้งขึ้นแล้วหมุน', en: 'The measured rotation does not match gravity. Retry holding the phone upright while turning it.' },
  compass_needs_calibration: { th: 'เข็มทิศตอบสนองปกติ แต่ทิศคลาดจาก gyroscope ควรปรับเทียบโดยหมุนเครื่องเป็นเลข 8 หรือเอาออกจากเคสแม่เหล็ก', en: 'The compass responds, but its heading is off from the gyroscope. Calibrate with a figure-of-eight motion or remove a magnetic case.' },
  far_not_seen: { th: 'จับระยะใกล้ได้ แต่ยังไม่เห็นค่ากลับเป็นไกลก่อนไปขั้นถัดไป', en: 'Near was detected; the value had not returned to far before the next step.' },
  fold_one_screen_read: { th: 'เครื่องพับได้ ค่านี้เป็นของจอที่เปิดอยู่ตอนตรวจ', en: 'Foldable: these values are for the screen in use during the inspection.' },
  fold_other_screen_not_tested: { th: 'ยังไม่ได้ตรวจจออีกด้านของเครื่องพับ', en: 'The other screen of this foldable was not tested.' },
  spots_need_motion: { th: 'พบจุดมืดในภาพ แต่ภาพไม่ขยับระหว่างถ่าย จึงแยกไม่ได้ว่าจุดอยู่บนเลนส์หรือบนพื้นผิว ลองใหม่โดยขยับเครื่องช้า ๆ', en: 'A dark spot was seen, but the image did not move, so it may be on the surface rather than the lens. Retry while moving the phone slowly.' },
  spot_check_skipped: { th: 'ยังไม่ได้ถ่ายพื้นเรียบเพื่อหาจุดมืด', en: 'The plain-surface check for dark spots was not done.' },
  knox_guard_active: { th: 'Samsung Knox Guard ทำงานอยู่ เครื่องผูกกับผู้ให้สินเชื่อหรือผู้ขาย ซึ่งล็อกเครื่องจากระยะไกลได้ถ้าค้างชำระ', en: 'Samsung Knox Guard is active: the phone is tied to a lender or seller who can lock it remotely if payments stop.' },
  knox_guard_locked: { th: 'Samsung Knox Guard ล็อกเครื่องนี้อยู่', en: 'Samsung Knox Guard has locked this phone.' },
  knox_guard_state_unknown: { th: 'Samsung Knox Guard (Device Services) มีสิทธิ์ผู้ดูแลเครื่อง ซึ่งพบในเครื่องที่ซื้อแบบผ่อนหรือติดสัญญา แอพอ่านไม่ได้ว่ายังผูกสัญญาอยู่หรือไม่ ให้ดูที่ Settings > About phone > Status information > Device Services และขอหลักฐานปิดยอดจากเจ้าของ', en: 'Samsung Knox Guard (Device Services) is a device admin, as on phones bought on installment or contract. The app cannot read whether the contract is still open: check Settings > About phone > Status information > Device Services and ask the owner for proof of settlement.' },
  knox_guard_completed: { th: 'เครื่องเคยลงทะเบียน Knox Guard และสถานะเป็นสิ้นสุดแล้ว', en: 'This phone was enrolled in Knox Guard and the state is now completed.' },
  knox_guard_not_enrolled: { th: 'Knox Guard อยู่ในสถานะที่ไม่ได้ควบคุมเครื่อง', en: 'Knox Guard is in a state that does not control the phone.' },
  finance_admin_active: { th: 'แอพล็อกเครื่องของผู้ให้สินเชื่อมีสิทธิ์ควบคุมเครื่องอยู่ มักพบในเครื่องที่ผ่อนหรือติดสัญญา ขอหลักฐานปิดยอดจากเจ้าของ', en: 'A lender’s lock app controls this phone, as on financed or contract devices. Ask the owner for proof of settlement.' },
  finance_lock_may_be_hidden: { th: 'ล็อกผ่อนระดับผู้ผลิตของบางยี่ห้อมองไม่เห็นจากแอพ', en: 'Some manufacturer-level finance locks are invisible to an app.' },
  no_lock_signal: { th: 'ไม่พบสัญญาณบนเครื่อง ซึ่งยังไม่ใช่การยืนยันว่าเครื่องไม่ติดล็อก', en: 'No signal found on the phone. That does not confirm the phone is unlocked.' },
  work_profile_present: { th: 'มี work profile หรือเครื่องเป็นขององค์กร', en: 'A work profile exists or the phone belongs to an organisation.' },
  mdm_app_installed: { th: 'มีแอพจัดการเครื่องขององค์กรติดตั้งอยู่ แต่ยังไม่มีสิทธิ์ควบคุมเครื่อง', en: 'An organisation’s management app is installed but does not control the phone.' },
  sim_network_locked: { th: 'ซิมที่ใส่อยู่ถูกปฏิเสธ เครื่องติดล็อกเครือข่าย', en: 'The inserted SIM was refused: the phone is locked to a carrier.' },
  sim_restricted: { th: 'ซิมถูกระงับหรือถูกจำกัดการใช้งาน', en: 'The SIM is disabled or restricted.' },
  sim_lock_needs_other_carrier: { th: 'ซิมที่ใส่อยู่ใช้งานได้ จะรู้ว่าติดล็อกเครือข่ายหรือไม่ต้องลองใส่ซิมของค่ายอื่น', en: 'The inserted SIM works. Only a SIM from another carrier can show a carrier lock.' },
  account_check_not_done: { th: 'ผู้ตรวจยังไม่ได้ยืนยันเรื่องบัญชีในเครื่อง', en: 'The inspector has not checked the accounts on the phone.' },
  account_still_signed_in: { th: 'ยังมีบัญชีอยู่ในเครื่อง หลังล้างเครื่องระบบจะถามรหัสของบัญชีเดิม ให้เจ้าของออกจากบัญชีก่อนส่งมอบ', en: 'An account is still signed in. After a reset the phone will ask for it; the owner must sign out before handing it over.' },
  inspector_confirmed_signed_out: { th: 'ผู้ตรวจยืนยันว่าไม่มีบัญชี Google หรือบัญชีผู้ผลิตเหลือในเครื่อง', en: 'The inspector confirmed no Google or manufacturer account remains on the phone.' },
  screen_lock_still_set: { th: 'ยังตั้งรหัสล็อกหน้าจออยู่ ให้เจ้าของปลดออกก่อนส่งมอบ', en: 'A screen lock is still set; the owner should remove it before handing over.' },
  not_detected_after_cover: { th: 'บังแล้วค่าไม่เปลี่ยน', en: 'No change when covered.' },
  too_dark_to_test: { th: 'ค่าแสงเริ่มต้นต่ำเกินไปจนวัดการลดลงไม่ได้ ลองตรวจซ้ำในที่สว่าง', en: 'The starting light level was too low to see a drop. Retry in a bright place.' },
  dead_zones: { th: 'มีบางช่องบนจอที่แตะไม่ติด', en: 'Some areas of the screen do not respond.' },
  multitouch_not_detected: { th: 'จับการแตะหลายนิ้วพร้อมกันไม่ได้', en: 'Multi-touch was not detected.' },
  multitouch_not_tested: { th: 'ยังไม่ได้ทดสอบการแตะหลายนิ้ว', en: 'Multi-touch was not tested.' },
  unexpected_touches: { th: 'มีการแตะเกิดขึ้นเองระหว่างไม่มีใครแตะ', en: 'Touches appeared while nobody touched the screen.' },
  volume_up_not_detected: { th: 'กดเพิ่มเสียงแล้วแอพไม่เห็น', en: 'Volume up was not detected.' },
  volume_down_not_detected: { th: 'กดลดเสียงแล้วแอพไม่เห็น', en: 'Volume down was not detected.' },
  partly_tested: { th: 'ทดสอบได้บางส่วน', en: 'Partly tested.' },
  power_not_detected: { th: 'ไม่เห็นจอดับหลังกดปุ่ม', en: 'The screen did not turn off.' },
  not_enrolled: { th: 'ยังไม่ได้ลงทะเบียนนิ้วหรือใบหน้าในเครื่อง', en: 'No finger or face is enrolled.' },
  cancelled: { th: 'ยกเลิกการสแกน', en: 'The scan was cancelled.' },
  lockout: { th: 'สแกนผิดหลายครั้งจนระบบล็อกชั่วคราว', en: 'Too many failed attempts; temporarily locked.' },
  not_recognized: { th: 'สแกนไม่ผ่าน', en: 'Not recognised.' },
  user_reported_defect: { th: 'ผู้ใช้แจ้งว่าพบตำหนิ', en: 'The user reported a defect.' },
  user_reported_no_defect: { th: 'ผู้ใช้แจ้งว่าไม่พบตำหนิ', en: 'The user reported no defect.' },
  camera_open_failed: { th: 'เปิดกล้องไม่สำเร็จ', en: 'The camera did not open.' },
  no_frames: { th: 'เปิดกล้องได้แต่ไม่มีภาพ', en: 'The camera opened but sent no frames.' },
  frozen_stream: { th: 'ภาพค้าง', en: 'The image is frozen.' },
  too_dark: { th: 'ภาพมืดผิดปกติ ตรวจว่ามีอะไรบังเลนส์', en: 'Unusually dark; check that nothing covers the lens.' },
  blurry: { th: 'ภาพเบลอ เลนส์อาจสกปรกหรือเสียหาย', en: 'Blurry; the lens may be dirty or damaged.' },
  uneven_sharpness: { th: 'บางส่วนของภาพเบลอกว่าส่วนอื่น อาจมีรอยหรือคราบ', en: 'One region is much blurrier; there may be a mark or smudge.' },
  focus_not_changing: { th: 'สั่งโฟกัสแล้วความคมไม่เปลี่ยน', en: 'Sharpness did not change when focusing.' },
  dark_spots: { th: 'พบจุดมืดที่อยู่ตำแหน่งเดิมแม้ขยับเครื่อง อาจเป็นฝุ่นในกล้องหรือเซ็นเซอร์เสีย', en: 'A dark spot stayed in place while the phone moved: dust inside the camera or a sensor defect.' },
  surface_not_flat: { th: 'พื้นที่เล็งไม่เรียบพอจะหาจุดมืด', en: 'The surface was not plain enough to look for spots.' },
  already_plugged: { th: 'เสียบชาร์จอยู่ตั้งแต่เริ่มตรวจ', en: 'Already charging when the inspection started.' },
  charger_not_detected: { th: 'ไม่เห็นการชาร์จ', en: 'Charging was not detected.' },
  user_says_unsupported: { th: 'ผู้ใช้แจ้งว่ารุ่นนี้ไม่รองรับ', en: 'The user says this model does not support it.' },
  device_owner_present: { th: 'เครื่องถูกจัดการโดยองค์กรหรือผู้ให้สินเชื่อ (device owner)', en: 'Managed by an organisation or lender (device owner).' },
  device_admin_active: { th: 'มีแอพผู้ดูแลเครื่องที่ล็อกหรือล้างเครื่องจากระยะไกลได้', en: 'A device admin app can lock or erase the phone remotely.' },
  restriction_no_factory_reset: { th: 'ถูกตั้งค่าห้ามรีเซ็ตเครื่อง', en: 'Factory reset is blocked.' },
  restrictions_present: { th: 'มีข้อจำกัดที่ผู้ดูแลระบบตั้งไว้', en: 'Restrictions set by an administrator.' },
  kiosk_app_present: { th: 'พบแอพล็อกของผู้ให้สินเชื่อ (Device Lock)', en: 'A financing lock app is registered (Device Lock).' },
  lender_app_present: { th: 'พบแอพของผู้ให้สินเชื่อติดตั้งอยู่ เครื่องอาจอยู่ระหว่างผ่อน ขอหลักฐานปิดยอดจากเจ้าของ', en: 'A lender’s app is installed. The phone may be on an installment plan; ask the owner for proof of settlement.' },
  not_finding_lock_is_not_pass: { th: 'ไม่พบสัญญาณล็อกบนเครื่อง แต่ล็อกบางแบบมองไม่เห็นจากแอพ ต้องเช็คด้วย IMEI', en: 'No lock signals found, but some locks are invisible to apps; check by IMEI.' },
  not_readable_on_platform: { th: 'ระบบนี้ไม่เปิดให้แอพอ่านสถานะล็อก', en: 'This platform does not expose lock status.' },
  provider_not_connected: { th: 'ยังไม่ได้เชื่อมกับผู้ให้บริการเช็ค IMEI', en: 'No IMEI provider is connected yet.' },
  imei_not_entered: { th: 'ยังไม่ได้ใส่ IMEI', en: 'No IMEI entered.' },
  partly_skipped: { th: 'ข้ามบางขั้น', en: 'Some steps were skipped.' },
  lens_not_exposed: { th: 'ระบบไม่เปิดให้แอพใช้เลนส์นี้', en: 'The system does not let apps use this lens.' },
};

type MetricLabel = { th: string; en: string; unit?: string };

export const METRIC_TEXT: Record<string, MetricLabel> = {
  manufacturer: { th: 'ผู้ผลิต', en: 'Manufacturer' },
  brand: { th: 'ยี่ห้อ', en: 'Brand' },
  model: { th: 'รหัสรุ่น', en: 'Model code' },
  marketName: { th: 'ชื่อรุ่น', en: 'Model name' },
  soc: { th: 'ชิป', en: 'Chip' },
  os: { th: 'ระบบปฏิบัติการ', en: 'OS' },
  sdkInt: { th: 'API level', en: 'API level' },
  securityPatch: { th: 'Security patch', en: 'Security patch' },
  patchAgeDays: { th: 'อายุ patch', en: 'Patch age', unit: 'd' },
  buildType: { th: 'ชนิด build', en: 'Build type' },
  rootPaths: { th: 'ไฟล์ root ที่พบ', en: 'Root files found' },
  hooks: { th: 'เครื่องมือดักโค้ด', en: 'Hooks' },
  verifiedBootState: { th: 'Verified Boot', en: 'Verified Boot' },
  bootloaderLocked: { th: 'Bootloader ล็อกอยู่', en: 'Bootloader locked' },
  adbEnabled: { th: 'USB debugging', en: 'USB debugging' },
  developerOptionsEnabled: { th: 'ตัวเลือกนักพัฒนา', en: 'Developer options' },
  cores: { th: 'จำนวนคอร์', en: 'Cores' },
  abi: { th: 'สถาปัตยกรรม', en: 'ABI' },
  maxFreqMHz: { th: 'ความถี่สูงสุด', en: 'Max frequency', unit: 'MHz' },
  threadsChecked: { th: 'รอบคำนวณที่ตรวจ', en: 'Runs checked' },
  wrongResults: { th: 'รอบที่คำนวณผิด', en: 'Wrong runs' },
  singleThreadMs: { th: 'คอร์เดียว', en: 'Single core', unit: 'ms' },
  multiThreadMs: { th: 'ทุกคอร์', en: 'All cores', unit: 'ms' },
  threads: { th: 'จำนวนเธรด', en: 'Threads' },
  singleThreadScore: { th: 'คะแนนคอร์เดียว', en: 'Single-core score' },
  multiThreadScore: { th: 'คะแนนทุกคอร์', en: 'Multi-core score' },
  totalGb: { th: 'ทั้งหมด', en: 'Total', unit: 'GB' },
  availableGb: { th: 'ว่าง', en: 'Available', unit: 'GB' },
  freeGb: { th: 'ว่าง', en: 'Free', unit: 'GB' },
  testedMb: { th: 'ขนาดที่ทดสอบ', en: 'Tested', unit: 'MB' },
  mismatches: { th: 'ตำแหน่งที่ผิด', en: 'Mismatches' },
  writeMBps: { th: 'ความเร็วเขียน', en: 'Write speed', unit: 'MB/s' },
  readMBps: { th: 'ความเร็วอ่าน', en: 'Read speed', unit: 'MB/s' },
  match: { th: 'ข้อมูลตรงกัน', en: 'Data matched' },
  screen: { th: 'จอที่ตรวจ', en: 'Screen' },
  resolution: { th: 'ความละเอียด', en: 'Resolution' },
  densityDpi: { th: 'ความหนาแน่น', en: 'Density', unit: 'dpi' },
  diagonalInches: { th: 'ขนาดจอ', en: 'Diagonal', unit: 'in' },
  maxRefreshHz: { th: 'Refresh rate สูงสุด', en: 'Max refresh', unit: 'Hz' },
  refreshRates: { th: 'Refresh rate ที่รองรับ', en: 'Refresh rates', unit: 'Hz' },
  hdr: { th: 'HDR', en: 'HDR' },
  defectsSeen: { th: 'พบตำหนิ', en: 'Defects seen' },
  coveragePercent: { th: 'แตะติด', en: 'Coverage', unit: '%' },
  deadCells: { th: 'ช่องที่แตะไม่ติด', en: 'Dead cells' },
  maxTouches: { th: 'นิ้วพร้อมกันสูงสุด', en: 'Max touches' },
  seconds: { th: 'ระยะเวลา', en: 'Duration', unit: 's' },
  touches: { th: 'การแตะที่พบ', en: 'Touches' },
  levelPercent: { th: 'ระดับแบต', en: 'Level', unit: '%' },
  health: { th: 'สุขภาพตามระบบ', en: 'Health (system)' },
  temperatureC: { th: 'อุณหภูมิ', en: 'Temperature', unit: '°C' },
  voltageMv: { th: 'แรงดัน', en: 'Voltage', unit: 'mV' },
  cycleCount: { th: 'รอบชาร์จ', en: 'Cycle count' },
  estimatedCapacityMah: { th: 'ความจุโดยประมาณ', en: 'Estimated capacity', unit: 'mAh' },
  designCapacityMah: { th: 'ความจุตามที่ระบุ', en: 'Design capacity', unit: 'mAh' },
  capacityPercent: { th: 'ความจุคงเหลือโดยประมาณ', en: 'Estimated capacity left', unit: '%' },
  charging: { th: 'กำลังชาร์จ', en: 'Charging' },
  plug: { th: 'ชนิดการชาร์จ', en: 'Plug' },
  currentMa: { th: 'กระแส', en: 'Current', unit: 'mA' },
  wireless: { th: 'ชาร์จไร้สาย', en: 'Wireless' },
  connected: { th: 'เชื่อมต่ออยู่', en: 'Connected' },
  latencyMs: { th: 'เวลาตอบกลับ', en: 'Latency', unit: 'ms' },
  rssiDbm: { th: 'ความแรงสัญญาณ', en: 'Signal', unit: 'dBm' },
  linkSpeedMbps: { th: 'ความเร็วลิงก์', en: 'Link speed', unit: 'Mbps' },
  accessPoints: { th: 'Wi-Fi ที่พบ', en: 'Networks found' },
  simState: { th: 'สถานะซิม', en: 'SIM state' },
  sims: { th: 'ซิมที่ใช้งานได้', en: 'Active SIMs' },
  signalLevel: { th: 'ระดับสัญญาณ (0-4)', en: 'Signal level (0-4)' },
  signalDbm: { th: 'ความแรงสัญญาณ', en: 'Signal', unit: 'dBm' },
  devicesFound: { th: 'อุปกรณ์ที่พบ', en: 'Devices found' },
  strongestRssiDbm: { th: 'สัญญาณแรงสุด', en: 'Strongest signal', unit: 'dBm' },
  satellitesVisible: { th: 'ดาวเทียมที่เห็น', en: 'Satellites seen' },
  satellitesUsed: { th: 'ดาวเทียมที่ใช้คำนวณ', en: 'Satellites used' },
  bestCn0: { th: 'สัญญาณแรงสุด', en: 'Best C/N0', unit: 'dB-Hz' },
  timeToFixS: { th: 'เวลาหาตำแหน่ง', en: 'Time to fix', unit: 's' },
  accuracyM: { th: 'ความแม่นยำ', en: 'Accuracy', unit: 'm' },
  constellations: { th: 'ระบบดาวเทียม', en: 'Constellations' },
  enabled: { th: 'เปิดอยู่', en: 'Enabled' },
  tagTechnologies: { th: 'ชนิดบัตรที่อ่านได้', en: 'Tag technologies' },
  speakerSnrDb: { th: 'SNR', en: 'SNR', unit: 'dB' },
  speakerCorrelation: { th: 'ความตรงกับเสียงต้นฉบับ', en: 'Correlation' },
  speakerThdPercent: { th: 'ความเพี้ยน (THD)', en: 'Distortion (THD)', unit: '%' },
  speakerLatencyMs: { th: 'ความหน่วง', en: 'Latency', unit: 'ms' },
  speakerWeakBands: { th: 'ย่านความถี่ที่เบา', en: 'Weak bands' },
  earpieceSnrDb: { th: 'SNR', en: 'SNR', unit: 'dB' },
  earpieceCorrelation: { th: 'ความตรงกับเสียงต้นฉบับ', en: 'Correlation' },
  earpieceThdPercent: { th: 'ความเพี้ยน (THD)', en: 'Distortion (THD)', unit: '%' },
  earpieceLatencyMs: { th: 'ความหน่วง', en: 'Latency', unit: 'ms' },
  earpieceWeakBands: { th: 'ย่านความถี่ที่เบา', en: 'Weak bands' },
  noiseDbfs: { th: 'เสียงรอบข้าง', en: 'Background', unit: 'dBFS' },
  challengeAttempts: { th: 'จำนวนครั้งที่ให้ฟัง', en: 'Listening attempts' },
  micsTested: { th: 'ไมค์ที่วัดได้', en: 'Microphones measured' },
  mic1SnrDb: { th: 'ไมค์ 1 SNR', en: 'Mic 1 SNR', unit: 'dB' },
  mic2SnrDb: { th: 'ไมค์ 2 SNR', en: 'Mic 2 SNR', unit: 'dB' },
  mic1LevelDbfs: { th: 'ไมค์ 1 ระดับเสียง', en: 'Mic 1 level', unit: 'dBFS' },
  mic2LevelDbfs: { th: 'ไมค์ 2 ระดับเสียง', en: 'Mic 2 level', unit: 'dBFS' },
  mic1SpeechDeltaDb: { th: 'ไมค์ 1 เสียงพูดดังกว่าพื้น', en: 'Mic 1 speech over floor', unit: 'dB' },
  mic2SpeechDeltaDb: { th: 'ไมค์ 2 เสียงพูดดังกว่าพื้น', en: 'Mic 2 speech over floor', unit: 'dB' },
  audioRatioDb: { th: 'เสียงสั่นดังกว่าพื้น', en: 'Audio on/off', unit: 'dB' },
  accelRatioDb: { th: 'แรงสั่นมากกว่าพื้น', en: 'Accel on/off', unit: 'dB' },
  pulsesHeard: { th: 'จังหวะที่ไมค์ได้ยิน', en: 'Pulses heard' },
  pulsesFelt: { th: 'จังหวะที่ accelerometer รับได้', en: 'Pulses felt' },
  pulses: { th: 'จังหวะที่สั่ง', en: 'Pulses played' },
  lumaOff: { th: 'ความสว่างตอนปิด', en: 'Brightness off' },
  lumaOn: { th: 'ความสว่างตอนเปิด', en: 'Brightness on' },
  deltaLuma: { th: 'ความสว่างที่เพิ่ม', en: 'Brightness gain' },
  exposureLocked: { th: 'ล็อกค่าแสง', en: 'Exposure locked' },
  gravity: { th: 'แรงโน้มถ่วงที่วัดได้', en: 'Gravity', unit: 'm/s²' },
  noise: { th: 'ความแกว่งขณะนิ่ง', en: 'Noise at rest' },
  rateHz: { th: 'อัตราการส่งค่า', en: 'Sample rate', unit: 'Hz' },
  gravityTurnDeg: { th: 'มุมที่แรงโน้มถ่วงเปลี่ยน', en: 'Gravity turn', unit: '°' },
  restBias: { th: 'ค่าหมุนขณะนิ่ง', en: 'Bias at rest', unit: 'rad/s' },
  rotationDeg: { th: 'มุมที่หมุน', en: 'Rotation', unit: '°' },
  gravityErrorDeg: { th: 'คลาดจากแรงโน้มถ่วง', en: 'Gravity error', unit: '°' },
  magneticErrorDeg: { th: 'คลาดจากเข็มทิศ', en: 'Compass error', unit: '°' },
  fieldUt: { th: 'สนามแม่เหล็ก', en: 'Field', unit: 'µT' },
  magneticTurnDeg: { th: 'มุมที่ทิศเปลี่ยน', en: 'Field turn', unit: '°' },
  pressureHpa: { th: 'ความกดอากาศ', en: 'Pressure', unit: 'hPa' },
  near: { th: 'จับระยะใกล้ได้', en: 'Near detected' },
  farAgain: { th: 'กลับเป็นไกลได้', en: 'Far again' },
  startLux: { th: 'แสงก่อนบัง', en: 'Light before', unit: 'lux' },
  lowestLux: { th: 'แสงต่ำสุดตอนบัง', en: 'Lowest light', unit: 'lux' },
  volumeUp: { th: 'ปุ่มเพิ่มเสียง', en: 'Volume up' },
  volumeDown: { th: 'ปุ่มลดเสียง', en: 'Volume down' },
  screenOff: { th: 'จอดับ', en: 'Screen off' },
  screenOn: { th: 'จอติด', en: 'Screen on' },
  works: { th: 'ใช้งานได้', en: 'Works' },
  types: { th: 'ชนิด', en: 'Types' },
  enrolled: { th: 'ลงทะเบียนแล้ว', en: 'Enrolled' },
  equivFocalMm: { th: 'ทางยาวโฟกัสเทียบ 35 มม.', en: '35 mm equivalent', unit: 'mm' },
  megapixels: { th: 'ความละเอียดเซ็นเซอร์', en: 'Sensor', unit: 'MP' },
  frames: { th: 'จำนวนภาพที่ได้', en: 'Frames' },
  brightness: { th: 'ความสว่าง', en: 'Brightness' },
  sharpness: { th: 'ความคม', en: 'Sharpness' },
  uniformity: { th: 'ความสม่ำเสมอของความคม', en: 'Sharpness uniformity' },
  focusRange: { th: 'ความคมเปลี่ยนตามโฟกัส', en: 'Focus response' },
  spots: { th: 'จุดมืดที่อยู่กับที่', en: 'Fixed dark spots' },
  micSource: { th: 'โหมดไมค์ที่ใช้วัด', en: 'Microphone mode' },
  financeAdmins: { th: 'แอพล็อกที่ควบคุมเครื่อง', en: 'Lock apps in control' },
  knoxGuardState: { th: 'สถานะ Knox Guard', en: 'Knox Guard state' },
  workProfile: { th: 'Work profile', en: 'Work profile' },
  mdmApps: { th: 'แอพจัดการเครื่องที่ติดตั้ง', en: 'Management apps installed' },
  organizationOwned: { th: 'เครื่องขององค์กร', en: 'Organisation-owned' },
  simStates: { th: 'สถานะซิม', en: 'SIM states' },
  accountsRemoved: { th: 'ออกจากบัญชีแล้ว', en: 'Accounts removed' },
  screenLockSet: { th: 'ตั้งล็อกหน้าจออยู่', en: 'Screen lock set' },
  deviceOwner: { th: 'Device owner', en: 'Device owner' },
  deviceAdmins: { th: 'แอพผู้ดูแลเครื่อง', en: 'Device admins' },
  restrictions: { th: 'ข้อจำกัด', en: 'Restrictions' },
  kioskApps: { th: 'แอพล็อกของผู้ให้สินเชื่อ', en: 'Financing lock apps' },
  lenderApps: { th: 'แอพผู้ให้สินเชื่อ', en: 'Lender apps' },
};

/** Metrics worth one line under a result, in order; the first two that have a value are shown. */
export const HEADLINE_METRICS: Record<string, string[]> = {
  device_identity: ['marketName', 'model', 'soc'],
  os: ['os', 'securityPatch'],
  device_integrity: ['verifiedBootState', 'rootPaths'],
  cpu: ['cores', 'soc'],
  cpu_benchmark: ['singleThreadScore', 'multiThreadScore'],
  memory: ['totalGb', 'availableGb'],
  storage: ['totalGb', 'freeGb'],
  storage_read_write: ['writeMBps', 'readMBps'],
  display_spec: ['resolution', 'maxRefreshHz'],
  touchscreen: ['coveragePercent', 'maxTouches'],
  ghost_touch: ['touches'],
  battery: ['capacityPercent', 'levelPercent', 'cycleCount', 'temperatureC'],
  charging_port: ['plug', 'currentMa'],
  wifi: ['latencyMs', 'rssiDbm', 'accessPoints'],
  mobile_network: ['signalLevel', 'latencyMs'],
  bluetooth: ['devicesFound'],
  location: ['satellitesVisible', 'bestCn0'],
  nfc: ['tagTechnologies'],
  speaker: ['speakerSnrDb', 'speakerThdPercent'],
  earpiece: ['earpieceSnrDb'],
  microphone: ['micsTested', 'mic1SnrDb'],
  vibration: ['audioRatioDb', 'accelRatioDb'],
  accelerometer: ['gravity'],
  gyroscope: ['rotationDeg', 'gravityErrorDeg'],
  magnetometer: ['fieldUt'],
  barometer: ['pressureHpa'],
  light_sensor: ['startLux', 'lowestLux'],
  biometric: ['types'],
  camera_lens: ['megapixels', 'sharpness'],
  flashlight: ['deltaLuma'],
  lock_signals: ['deviceOwner', 'deviceAdmins', 'restrictions'],
  lock_finance: ['financeAdmins', 'knoxGuardState', 'lenderApps', 'kioskApps'],
  lock_management: ['deviceOwner', 'workProfile', 'deviceAdmins', 'restrictions'],
  lock_sim: ['simStates'],
};

/** "Label value · Label value" for the line under a result, or '' when nothing is worth showing. */
export function headline(testId: string, metrics: Record<string, unknown>, language: Language): string {
  return (HEADLINE_METRICS[testId] ?? [])
    .filter((key) => metrics[key] != null && metrics[key] !== '')
    .slice(0, 2)
    .map((key) => {
      const m = formatMetric(key, metrics[key], language);
      return `${m.label} ${m.value}`;
    })
    .join(' · ');
}

export function t(text: Text, language: Language): string {
  return text[language];
}

export function testName(testId: string, language: Language): string {
  return TEST_TEXT[testId]?.name[language] ?? testId;
}

const FACING_TEXT: Record<string, Text> = {
  back: { th: 'กล้องหลัง', en: 'Back camera' },
  front: { th: 'กล้องหน้า', en: 'Front camera' },
  external: { th: 'กล้องภายนอก', en: 'External camera' },
};

const SCREEN_TEXT: Record<string, Text> = {
  cover: { th: 'จอนอก', en: 'Cover screen' },
  inner: { th: 'จอใน', en: 'Inner screen' },
};

/** Lens type from the 35 mm equivalent focal length. */
function lensRole(equivFocalMm: number, language: Language): string {
  if (equivFocalMm < 20) return language === 'th' ? 'มุมกว้างพิเศษ' : 'ultra-wide';
  if (equivFocalMm < 36) return language === 'th' ? 'มุมกว้าง' : 'wide';
  if (equivFocalMm < 60) return language === 'th' ? 'ระยะปกติ' : 'standard';
  return language === 'th' ? 'เทเล' : 'telephoto';
}

/**
 * The name of a result as people read it. Results with a subject get it in words: a camera
 * lens stored as "back 5.4mm f/1.8 #5" reads "กล้องหลัง มุมกว้าง (23 มม.)", and the screens of
 * a foldable read "จอสัมผัส · จอนอก".
 */
export function resultTitle(result: Pick<TestResult, 'testId' | 'subject' | 'metrics'>, language: Language): string {
  const name = testName(result.testId, language);
  const subject = result.subject;
  if (!subject) return name;
  if (result.testId === 'camera_lens') {
    const [facing, ...rest] = subject.split(' ');
    const base = FACING_TEXT[facing ?? '']?.[language] ?? name;
    const equiv = result.metrics.equivFocalMm;
    if (typeof equiv === 'number' && equiv > 0) {
      // Rounded once, so the role and the number can never disagree at a boundary.
      const mm = Math.round(equiv);
      return `${base} ${lensRole(mm, language)} (${mm} ${language === 'th' ? 'มม.' : 'mm'})`;
    }
    return [base, ...rest.filter((part) => !part.startsWith('#'))].join(' ');
  }
  const screen = SCREEN_TEXT[subject]?.[language];
  return screen ? `${name} · ${screen}` : `${name} · ${subject}`;
}

export function testHow(testId: string, language: Language): string {
  return TEST_TEXT[testId]?.how[language] ?? '';
}

export function reasonText(code: string, language: Language): string {
  return REASON_TEXT[code]?.[language] ?? code;
}

/** "Label: value unit", with booleans as yes/no. */
export function formatMetric(key: string, value: unknown, language: Language): { label: string; value: string } {
  const label = METRIC_TEXT[key]?.[language] ?? key;
  const unit = METRIC_TEXT[key]?.unit;
  let text: string;
  if (value == null) text = language === 'th' ? 'ไม่มีข้อมูล' : 'n/a';
  else if (key === 'screen' && typeof value === 'string' && SCREEN_TEXT[value]) text = SCREEN_TEXT[value][language];
  else if (typeof value === 'boolean') text = value ? (language === 'th' ? 'ใช่' : 'Yes') : language === 'th' ? 'ไม่' : 'No';
  else text = unit && typeof value === 'number' ? `${value} ${unit}` : unit && typeof value === 'string' && key === 'refreshRates' ? `${value} ${unit}` : String(value);
  return { label, value: text };
}
