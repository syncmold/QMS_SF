/* Fixed report layouts, one per process. They follow the reports exported by
 * Suzhou's current system (系统检验记录) and the paper forms SFQR-PR04-203,
 * SFQR-PD04-201/202/204/205. Where the two differ the PAPER FORM wins (decided 2026-12-16):
 * names, numbering, options, number of readings. What only the system's records have stays.
 * Two things are on purpose not as on paper: a first / last piece report is one check, and its
 * 14 defect codes are a legend.
 *
 * This file names the fields and checks; `form.js` says where each stands on the form. The entry page,
 * the Excel export and the PDF all draw that. Refs used there (`cell`): 'partNo' = header field,
 * '@n' = sampling value, 'fiveS.s1' = block value.
 * `notes`: lines of explanation under a block (the 5S scale).
 * `extra`: fields the paper form does not have. Own area below the form, own sheet in the Excel file.
 *
 * Colour rule from the paper forms: green = filled by the system, orange = filled
 * or picked by the user. Here: src 'auto' = green, 'input' / 'select' = orange.
 *
 * Field: { k, l: label{tw,cn,vi,th}, t: type, src, req, opts, from }
 *   src 'auto'   = the system fills it. With `lookup: true` the value comes from master data or MHR;
 *                  when there is no source value the field turns orange and the user types it.
 *   src 'preset' = the system fills it first (clock, login, calculation) and the user may change it.
 *   t: text | int | num | date | datetime | time | enum | bool | okng | score | person
 */
(function (root) {
  'use strict';
  function L(tw, cn, vi, th) { return { tw: tw, cn: cn, vi: vi, th: th }; }

  var F = {
    archiveNo: { k: 'archiveNo', l: L('存檔編號', '存档编号', 'Số lưu trữ', 'เลขที่จัดเก็บ'), t: 'text', src: 'auto' },
    partNo:    { k: 'partNo', l: L('料號', '料号', 'Mã liệu', 'รหัสชิ้นส่วน'), t: 'text', src: 'input', req: true, list: 'parts' },
    desc:      { k: 'desc', l: L('品名規格', '品名规格', 'Tên quy cách', 'ชื่อ/สเปก'), t: 'text', src: 'auto', from: 'partNo', lookup: true },
    custPn:    { k: 'custPn', l: L('客戶料號', '客户料号', 'Mã KH', 'รหัสลูกค้า'), t: 'text', src: 'auto', from: 'partNo', lookup: true },
    customer:  { k: 'customer', l: L('客戶名稱', '客户名称', 'Khách hàng', 'ลูกค้า'), t: 'text', src: 'auto', from: 'wo', lookup: true },
    custCode:  { k: 'custCode', l: L('客戶編號', '客户编号', 'Mã khách hàng', 'รหัสลูกค้า (ระบบ)'), t: 'text', src: 'auto', from: 'wo', lookup: true },
    model:     { k: 'model', l: L('機種', '机种', 'Model', 'รุ่น'), t: 'text', src: 'auto', from: 'wo', lookup: true },
    wo:        { k: 'wo', l: L('工單號碼', '工单号码', 'Số lệnh SX', 'เลขใบสั่งผลิต'), t: 'text', src: 'input', req: true },
    line:      { k: 'line', l: L('線別', '线别', 'Chuyền', 'ไลน์'), t: 'text', src: 'input', req: true, list: 'lines' },
    barcode:   { k: 'barcode', l: L('條碼編號', '条码编号', 'Mã vạch', 'บาร์โค้ด'), t: 'text', src: 'input' },
    result:    { k: 'result', l: L('檢驗判定', '检验判定', 'Kết luận', 'ผลตัดสิน'), t: 'enum', src: 'preset', req: true, opts: 'lotResult' },
    reportDate:{ k: 'reportDate', l: L('報告日期', '报告日期', 'Ngày báo cáo', 'วันที่รายงาน'), t: 'date', src: 'preset' },
    shift:     { k: 'shift', l: L('班別', '班别', 'Ca', 'กะ'), t: 'enum', src: 'preset', req: true, opts: 'shift' },
    inspector: { k: 'inspector', l: L('檢驗員', '检验员', 'Người kiểm', 'ผู้ตรวจ'), t: 'person', src: 'auto' },
    reviewer:  { k: 'reviewer', l: L('審核', '审核', 'Người duyệt', 'ผู้ตรวจทาน'), t: 'person', src: 'input', sign: true },
    approver:  { k: 'approver', l: L('核准', '核准', 'Phê duyệt', 'ผู้อนุมัติ'), t: 'person', src: 'input', sign: true }
  };
  function f(base, over) { var o = {}; for (var k in base) o[k] = base[k]; for (k in over || {}) o[k] = over[k]; return o; }

  /* The eight appearance checks of FQC and OQC; Suzhou asked for the same block on the first / last
   * piece report (note on the paper form). Keys keep the order of the first version, the numbers are the paper's. */
  var APPEAR_8 = { k: 'appear', kind: 'okng', l: L('外觀檢驗', '外观检验', 'Kiểm tra ngoại quan', 'ตรวจลักษณะภายนอก'), rows: [
    { k: 'a1', l: no(1, L('毛邊', '毛边', 'Bavia', 'ครีบ')) }, { k: 'a5', l: no(2, L('刮傷', '刮伤', 'Trầy xước', 'รอยขีดข่วน')) },
    { k: 'a2', l: no(3, L('油污', '油污', 'Dầu bẩn', 'คราบน้ำมัน')) }, { k: 'a6', l: no(4, L('電鍍', '电镀', 'Mạ điện', 'การชุบ')) },
    { k: 'a3', l: no(5, L('定位', '定位', 'Định vị', 'ตำแหน่ง')) }, { k: 'a7', l: no(6, L('平整度', '平整度', 'Độ phẳng', 'ความเรียบ')) },
    { k: 'a4', l: no(7, L('組裝', '组装', 'Lắp ráp', 'การประกอบ')) }, { k: 'a8', l: no(8, L('包裝', '包装', 'Đóng gói', 'บรรจุภัณฑ์')) }
  ] };
  var DEFECT_CODES = [
    L('毛邊', '毛边', 'Bavia', 'ครีบ'), L('油污', '油污', 'Dầu bẩn', 'คราบน้ำมัน'), L('缺料', '缺料', 'Thiếu liệu', 'วัสดุขาด'),
    L('色差', '色差', 'Sai màu', 'สีเพี้ยน'), L('牙孔不良', '牙孔不良', 'Lỗ ren lỗi', 'รูเกลียวเสีย'), L('生銹', '生锈', 'Gỉ sét', 'สนิม'),
    L('變形', '变形', 'Biến dạng', 'ผิดรูป'), L('刮傷', '刮伤', 'Trầy xước', 'รอยขีดข่วน'), L('段差', '段差', 'Bậc (step)', 'ระดับต่าง'),
    L('間隙', '间隙', 'Khe hở (gap)', 'ช่องว่าง'), L('條碼不符', '条码不符', 'Mã vạch sai', 'บาร์โค้ดไม่ตรง'),
    L('組裝不符', '组装不符', 'Lắp ráp sai', 'ประกอบไม่ตรง'), L('標識不符', '标识不符', 'Nhãn sai', 'ฉลากไม่ตรง'),
    L('包裝不符', '包装不符', 'Đóng gói sai', 'บรรจุภัณฑ์ไม่ตรง')
  ];

  var JUDGE = L('判定', '判定', 'Đánh giá', 'ผลตัดสิน'), PNAME = L('品名', '品名', 'Tên hàng', 'ชื่อสินค้า');
  var SAMPLING = { k: 'sampling', kind: 'sampling', l: L('抽樣計劃', '抽样计划', 'Kế hoạch lấy mẫu', 'แผนการสุ่มตัวอย่าง') };

  function same(x) { return L(x, x, x, x); }
  var MA = L('主要缺點', '主要缺点', 'Lỗi chính', 'ข้อบกพร่องหลัก'), MI = L('次要缺點', '次要缺点', 'Lỗi phụ', 'ข้อบกพร่องรอง');
  function join(a, b) { return L(a.tw + ' ' + b.tw, a.cn + ' ' + b.cn, a.vi + ' ' + b.vi, a.th + ' ' + b.th); }
  function sampLabels(ma, mi, std, n) {
    var lv = L('檢驗水準', '检验水准', 'Mức AQL', 'ระดับ AQL'), ng = L('不良數', '不良数', 'Số lỗi', 'จำนวนเสีย');
    return { std: std, level: L('級別', '级别', 'Mức kiểm tra', 'ระดับการตรวจ'), aqlMA: join(lv, ma), aqlMI: join(lv, mi),
      acMA: join(ma, same('AC')), reMA: join(ma, same('RE')), acMI: join(mi, same('AC')), reMI: join(mi, same('RE')), n: n, ngMA: join(ng, ma), ngMI: join(ng, mi) };
  }
  var SAMP_L = sampLabels(MA, MI, L('抽樣計劃', '抽样计划', 'Tiêu chuẩn lấy mẫu', 'แผนการสุ่ม'), L('抽樣數', '抽样数', 'Cỡ mẫu', 'จำนวนตัวอย่าง'));
  // the incoming form: 抽樣計畫, 主缺 Ma / 次缺 Mi, 抽驗數
  var SAMP_IQC = sampLabels(L('主缺 Ma', '主缺 Ma', 'lỗi chính Ma', 'หลัก Ma'), L('次缺 Mi', '次缺 Mi', 'lỗi phụ Mi', 'รอง Mi'),
    L('抽樣計畫', '抽样计划', 'Tiêu chuẩn lấy mẫu', 'แผนการสุ่ม'), L('抽驗數', '抽验数', 'Cỡ mẫu', 'จำนวนตัวอย่าง'));
  SAMP_IQC.aqlMA = L('AQL 主缺 Ma', 'AQL 主缺 Ma', 'AQL lỗi chính Ma', 'AQL หลัก Ma'); SAMP_IQC.aqlMI = L('AQL 次缺 Mi', 'AQL 次缺 Mi', 'AQL lỗi phụ Mi', 'AQL รอง Mi');
  var ACT_L = {
    measure: L('不合格處理措施或注意事項', '不合格处理措施或注意事项', 'Biện pháp xử lý hàng không đạt', 'มาตรการจัดการของไม่ผ่าน'), dept: L('責任部門', '责任部门', 'Bộ phận phụ trách', 'แผนกรับผิดชอบ'),
    signer: L('簽名', '签名', 'Ký tên', 'ลงชื่อ'), due: L('要求完成日期', '要求完成日期', 'Hạn hoàn thành', 'วันที่ต้องเสร็จ'), done: L('實際完成日期', '实际完成日期', 'Ngày hoàn thành', 'วันที่เสร็จจริง')
  };
  /* number the labels the way the records do: "1.…" */
  function no(i, l) { return L(i + '.' + l.tw, i + '.' + l.cn, i + '. ' + l.vi, i + '. ' + l.th); }

  var T = {
    IQC: {
      code: 'IQC', sampStd: 'MIL-STD-105E', sampLabels: SAMP_IQC, serialPrefix: 'IQC',
      title: L('IQC 進料檢驗報告', 'IQC 进料检验报告', 'Báo cáo kiểm tra nguyên liệu đầu vào (IQC)', 'รายงานตรวจรับวัตถุดิบ (IQC)'),
      lotQtyKey: 'receivedQty', samples: 3,
      header: [
        f(F.archiveNo, { k: 'lotNo', l: L('批次管制編碼', '批次管制编码', 'Mã quản lý lô', 'รหัสควบคุมล็อต') }),
        f(F.archiveNo, { l: L('存檔編碼', '存档编码', 'Mã lưu trữ', 'รหัสจัดเก็บ') }),
        { k: 'specVer', l: L('版本', '版本', 'Phiên bản', 'เวอร์ชัน'), t: 'text', src: 'auto', from: 'standard', lookup: true },
        F.shift,
        { k: 'receiver', l: L('暫收人員', '暂收人员', 'Người nhận tạm', 'ผู้รับชั่วคราว'), t: 'person', src: 'input' },
        { k: 'arrivalDate', l: L('進貨日期', '进货日期', 'Ngày nhập hàng', 'วันที่รับของ'), t: 'date', src: 'preset', req: true },
        F.partNo, F.desc,
        { k: 'vendor', l: L('廠商名稱', '厂商名称', 'Nhà cung cấp', 'ผู้ขาย'), t: 'text', src: 'input', req: true, list: 'vendors' },
        { k: 'vendorCode', l: L('廠商編號', '厂商编号', 'Mã NCC', 'รหัสผู้ขาย'), t: 'text', src: 'auto', from: 'vendor', lookup: true },
        { k: 'po1', l: L('採購單號', '采购单号', 'Số PO', 'เลขที่ใบสั่งซื้อ'), t: 'text', src: 'input' },
        { k: 'po2', l: L('採購單號2', '采购单号2', 'Số PO 2', 'เลขที่ใบสั่งซื้อ 2'), t: 'text', src: 'input' },
        { k: 'po3', l: L('採購單號3', '采购单号3', 'Số PO 3', 'เลขที่ใบสั่งซื้อ 3'), t: 'text', src: 'input' },
        { k: 'deliveryQty', l: L('交貨數', '交货数', 'SL giao', 'จำนวนส่ง'), t: 'int', src: 'input', req: true },
        { k: 'shortQty', l: L('短收數', '短收数', 'SL thiếu', 'จำนวนขาด'), t: 'int', src: 'input' },
        { k: 'receivedQty', l: L('實收數', '实收数', 'SL thực nhận', 'จำนวนรับจริง'), t: 'int', src: 'auto', from: 'deliveryQty-shortQty-ngQty' },
        { k: 'outWhQty', l: L('入外倉數', '入外仓数', 'SL nhập kho ngoài', 'จำนวนเข้าคลังนอก'), t: 'int', src: 'input' },
        { k: 'ngQty', l: L('不良數', '不良数', 'SL lỗi', 'จำนวนเสีย'), t: 'int', src: 'input' },
        F.barcode, f(F.result, { l: JUDGE, opts: 'iqcResult' })
      ],
      blocks: [
        f(SAMPLING, { l: L('抽樣計畫', '抽样计划', 'Kế hoạch lấy mẫu', 'แผนการสุ่มตัวอย่าง') }),
        // `m`: the same check as an item of the part's standard. Its result is taken from there, so nobody enters it
        // twice; a check the standard does not have is 不適用 (struck out on paper) until the user says otherwise.
        { k: 'check', kind: 'okng-na', l: L('檢驗項目', '检验项目', 'Hạng mục kiểm tra', 'รายการตรวจ'), rows: [
          { k: 'c1', l: L('1.毛邊', '1.毛边', '1. Bavia', '1. ครีบ'), m: /^毛[邊边]$/ },
          { k: 'c2', l: L('2.刮傷', '2.刮伤', '2. Trầy xước', '2. รอยขีดข่วน'), m: /^刮[傷伤]$/ },
          { k: 'c3', l: L('3.髒汙', '3.脏污', '3. Bẩn', '3. สกปรก'), m: /^[髒脏][汙污]$/ },
          { k: 'c4', l: L('4.電鍍', '4.电镀', '4. Mạ điện', '4. การชุบ'), m: /^[電电][鍍镀]$/ },
          { k: 'c5', l: L('5.變形', '5.变形', '5. Biến dạng', '5. ผิดรูป'), m: /^[變变]形$/ },
          { k: 'c6', l: L('6.包裝', '6.包装', '6. Đóng gói', '6. บรรจุภัณฑ์'), m: /^包[裝装]$/ },
          { k: 'c7', l: L('7.版本', '7.版本', '7. Phiên bản', '7. เวอร์ชัน'), m: /^版本$/ },
          { k: 'c8', l: L('8.標簽', '8.标签', '8. Nhãn', '8. ฉลาก'), m: /^[標标][簽籤签]$/ },
          { k: 'c9', l: L('9.GP標識', '9.GP标识', '9. Nhãn GP', '9. ป้าย GP'), m: /^GP[標标][識识]$/i },
          { k: 'c10', l: same('10.MSDS'), m: /^MSDS$/i },
          { k: 'c11', l: L('11.編碼核對', '11.编码核对', '11. Đối chiếu mã', '11. ตรวจรหัส'), m: /^[編编][碼码]核[對对]$/ },
          { k: 'c12', l: L('12.綠色供應商', '12.绿色供应商', '12. NCC xanh', '12. ผู้ขายสีเขียว'), m: /^[綠绿]色供[應应]商$/, yesno: true },
          { k: 'c13', l: L('13.信耐性測試', '13.信耐性测试', '13. Thử độ tin cậy', '13. ทดสอบความทนทาน'), m: /^信[耐賴赖]性[測测][試试]$/ },
          { k: 'c14', l: L('14.鹽霧測試', '14.盐雾测试', '14. Thử phun muối', '14. ทดสอบละอองเกลือ'), m: /^[鹽盐][霧雾][測测][試试]$/ },
          { k: 'c15', l: L('15.治具檢測', '15.治具检测', '15. Kiểm bằng đồ gá', '15. ตรวจด้วยจิ๊ก'), m: /^治具[檢检][測测]$/ }
        ] },
        { k: 'count', kind: 'okng-ref', l: L('計數檢驗', '计数检验', 'Kiểm tra đếm', 'การตรวจนับ'), rows: [
          { k: 'assy3', l: L('16.組裝(3pcs)', '16.组装(3pcs)', '16. Lắp thử (3pcs)', '16. ประกอบ (3pcs)') },
          { k: 'rohs', m: /^RoHS/i, l: L('17.RoHS測試', '17.RoHS测试', '17. Thử RoHS', '17. ทดสอบ RoHS'), ref: L('報告編號', '报告编号', 'Số báo cáo', 'เลขที่รายงาน') },
          { k: 'thirdParty', m: /^[協协]力[廠厂]商/, l: L('18.協力廠商測試', '18.协力厂商测试', '18. Thử bên thứ ba', '18. ทดสอบโดยบุคคลที่สาม'), ref: L('報告編號', '报告编号', 'Số báo cáo', 'เลขที่รายงาน') }
        ] },
        { k: 'remark', kind: 'yesno-desc', l: L('其它事項', '其它事项', 'Mục khác', 'เรื่องอื่นๆ'), rows: [
          { k: 'trace', l: L('異常追蹤', '异常追踪', 'Theo dõi bất thường', 'ติดตามความผิดปกติ'), desc: L('問題描述', '问题描述', 'Mô tả vấn đề', 'รายละเอียดปัญหา') },
          { k: 'ecn', l: L('ECN變更', 'ECN变更', 'Thay đổi ECN', 'เปลี่ยนแปลง ECN'), ecn: true },
          { k: 'lotAbn', l: L('此次來料異常', '此次来料异常', 'Bất thường lô này', 'ความผิดปกติล็อตนี้'), desc: L('問題描述', '问题描述', 'Mô tả vấn đề', 'รายละเอียดปัญหา') }
        ], extras: [
          { k: 'stock', l: L('庫存累計', '库存累计', 'Tồn kho lũy kế', 'สต็อกสะสม'), t: 'stock' },
          { k: 'other', l: L('其它', '其它', 'Khác', 'อื่นๆ'), t: 'text' }
        ] }
      ],
      sign: [F.reviewer, F.inspector],
      extra: ['shift', 'barcode', '@acMA', '@reMA', '@acMI', '@reMI']
    },

    IPQC: {
      code: 'IPQC', serialPrefix: 'IPQC',
      title: L('巡檢記錄表', '巡检记录表', 'Biên bản kiểm tra tuần tra (IPQC)', 'บันทึกการตรวจระหว่างผลิต (IPQC)'),
      lotQtyKey: null, samples: 3,
      header: [
        f(F.archiveNo, { l: L('存檔編碼', '存档编码', 'Mã lưu trữ', 'รหัสจัดเก็บ') }), F.line, F.shift, F.wo, F.partNo, F.barcode,
        { k: 'inspDate', l: L('日期', '日期', 'Ngày', 'วันที่'), t: 'date', src: 'preset', req: true },
        { k: 'patrolTime', l: L('巡回時間', '巡回时间', 'Giờ tuần tra', 'เวลาตรวจ'), t: 'time', src: 'preset', req: true },
        f(F.model, { l: L('生產機種', '生产机种', 'Model sản xuất', 'รุ่นที่ผลิต') }), F.custPn, F.customer, F.desc, F.result
      ],
      blocks: [
        { k: 'fiveS', kind: 'score', max: 4, l: L('一、5S檢查', '一、5S检查', 'I. Kiểm tra 5S', '1) ตรวจ 5S'),
          notes: [
            L('0分 對5S推行毫無意願；1分 有意願，但尚未著手計劃；2分 有計劃，但尚未付出實施；3分 有實施，但不理想；4分 已有顯著改善成效甚至到無可挑剔的完善地步',
              '0分 对5S推行毫无意愿；1分 有意愿，但尚未着手计划；2分 有计划，但尚未付出实施；3分 有实施，但不理想；4分 已有显著改善成效甚至到无可挑剔的完善地步',
              '0 = không muốn làm 5S; 1 = muốn nhưng chưa lập kế hoạch; 2 = có kế hoạch nhưng chưa làm; 3 = đã làm nhưng chưa tốt; 4 = cải thiện rõ rệt, gần như hoàn hảo',
              '0 = ไม่คิดจะทำ 5S; 1 = อยากทำแต่ยังไม่วางแผน; 2 = มีแผนแต่ยังไม่ลงมือ; 3 = ทำแล้วแต่ยังไม่ดี; 4 = ดีขึ้นชัดเจนจนแทบไม่มีที่ติ'),
            L('備註：A1＝37分～40分為良好；A2＝29分～36分為好；A3＝28分以下為不合格', '备注：A1＝37分～40分为良好；A2＝29分～36分为好；A3＝28分以下为不合格',
              'Ghi chú: A1 = 37–40 điểm tốt; A2 = 29–36 khá; A3 ≤ 28 không đạt', 'หมายเหตุ: A1 = 37–40 ดี; A2 = 29–36 พอใช้; A3 ≤ 28 ไม่ผ่าน')
          ],
          rows: [
            { k: 's1', l: L('工作臺面是否乾淨整齊', '工作台面是否干净整齐', 'Mặt bàn sạch gọn', 'โต๊ะทำงานสะอาดเรียบร้อย') },
            { k: 's2', l: L('物料擺放區是否明確標示且分類存放', '物料摆放区是否明确标示且分类存放', 'Khu vật liệu có nhãn và phân loại', 'พื้นที่วางวัสดุมีป้ายและแยกประเภท') },
            { k: 's3', l: L('治具櫃之相關治具是否有分類擺放', '治具柜之相关治具是否有分类摆放', 'Đồ gá trong tủ được phân loại', 'จิ๊กในตู้จัดแยกประเภท') },
            { k: 's4', l: L('牆壁、地面、天花板是否清掃乾淨', '墙壁、地面、天花板是否清扫干净', 'Tường, sàn, trần sạch sẽ', 'ผนัง พื้น เพดานสะอาด') },
            { k: 's5', l: L('SOP貼放是否整齊', 'SOP贴放是否整齐', 'SOP dán ngay ngắn', 'ติด SOP เรียบร้อย') },
            { k: 's6', l: L('不良品及良品是否有明顯區分', '不良品及良品是否有明显区分', 'Phân biệt rõ hàng lỗi/đạt', 'แยกของดี/ของเสียชัดเจน') },
            { k: 's7', l: L('機器設備保養狀況如何', '机器设备保养状况如何', 'Tình trạng bảo dưỡng máy', 'สภาพการบำรุงรักษาเครื่อง') },
            { k: 's8', l: L('工治具清潔情形', '工治具清洁情形', 'Vệ sinh đồ gá', 'ความสะอาดของจิ๊ก') },
            { k: 's9', l: L('作業員有無戴手套作業', '作业员有无戴手套作业', 'Công nhân đeo găng tay', 'พนักงานสวมถุงมือ') },
            { k: 's10', l: L('通道是否順暢', '通道是否顺畅', 'Lối đi thông thoáng', 'ทางเดินโล่ง') }
          ] },
        { k: 'docs', kind: 'yesno', l: L('二、資料文件', '二、资料文件', 'II. Tài liệu', '2) เอกสาร'), rows: [
          { k: 'd1', l: L('作業人員是否依據SOP作業', '作业人员是否依据SOP作业', 'Làm theo SOP', 'ทำงานตาม SOP') },
          { k: 'd2', l: L('是否依最新版之ECN作業', '是否依最新版之ECN作业', 'Theo ECN mới nhất', 'ทำตาม ECN ล่าสุด') },
          { k: 'd3', l: L('量儀器具是否有自校與量化記錄', '量仪器具是否有自校与量化记录', 'Dụng cụ đo có tự hiệu chuẩn', 'เครื่องมือวัดมีบันทึกสอบเทียบ') },
          { k: 'd4', l: L('產綫的不良品是否正確標示區分', '产线的不良品是否正确标示区分', 'Hàng lỗi trên chuyền có nhãn', 'ของเสียในไลน์มีป้ายถูกต้อง') },
          { k: 'd5', l: L('不良品是否有專門的表單記錄', '不良品是否有专门的表单记录', 'Có biểu mẫu ghi hàng lỗi', 'มีแบบฟอร์มบันทึกของเสีย') },
          { k: 'd6', l: L('扭力計、電動起子是否標示規格扭力和正確標示區分', '扭力计、电动起子是否标示规格扭力和正确标示区分', 'Cờ lê lực/tua vít điện có nhãn lực và phân biệt đúng', 'ประแจวัดแรงบิด/ไขควงไฟฟ้ามีป้ายค่าแรงบิดและแยกถูกต้อง') },
          { k: 'd7', l: L('包裝是否依規定實施', '包装是否依规定实施', 'Đóng gói đúng quy định', 'บรรจุตามข้อกำหนด') },
          { k: 'd8', l: L('標簽是否正確', '标签是否正确', 'Nhãn đúng', 'ฉลากถูกต้อง') }
        ] },
        { k: 'appear', kind: 'okng', l: L('三、一般性外觀檢測', '三、一般性外观检测', 'III. Kiểm tra ngoại quan chung', '3) ตรวจลักษณะภายนอกทั่วไป'), rows: [
          { k: 'a1', l: L('毛刺', '毛刺', 'Bavia', 'ครีบ') }, { k: 'a2', l: L('油污', '油污', 'Dầu bẩn', 'คราบน้ำมัน') },
          { k: 'a3', l: L('電鍍', '电镀', 'Mạ điện', 'การชุบ') }, { k: 'a4', l: L('組裝', '组装', 'Lắp ráp', 'การประกอบ') },
          { k: 'a5', l: L('平整度', '平整度', 'Độ phẳng', 'ความเรียบ') }, { k: 'a6', l: L('刮傷', '刮伤', 'Trầy xước', 'รอยขีดข่วน') },
          { k: 'a7', l: L('角度', '角度', 'Góc', 'มุม') }, { k: 'a8', l: L('牙孔', '牙孔', 'Lỗ ren', 'รูเกลียว') },
          { k: 'a9', l: L('定位', '定位', 'Định vị', 'ตำแหน่ง') }
        ] },
        { k: 'extra', kind: 'yesno', l: L('附加', '附加', 'Bổ sung', 'เพิ่มเติม'), rows: [
          { k: 'e1', l: L('復測人員是否有微調', '复测人员是否有微调', 'Người đo lại có tinh chỉnh', 'ผู้วัดซ้ำมีการปรับละเอียด') },
          { k: 'e2', l: L('回收箱上的標簽是否清理乾淨', '回收箱上的标签是否清理干净', 'Nhãn thùng thu hồi đã gỡ sạch', 'ลอกฉลากกล่องรีไซเคิลแล้ว') },
          { k: 'e3', l: L('GP判定', 'GP判定', 'Đánh giá GP', 'การตัดสิน GP') }
        ] },
        { k: 'otherNote', kind: 'note', l: L('其他事項', '其他事项', 'Mục khác', 'เรื่องอื่นๆ') }
      ],
      sign: [F.reviewer, { k: 'leader', l: L('班長', '班长', 'Tổ trưởng', 'หัวหน้ากะ'), t: 'person', src: 'input', sign: true }, f(F.inspector, { l: L('巡檢員', '巡检员', 'Người tuần tra', 'ผู้ตรวจระหว่างผลิต') })],
      extra: ['shift', 'customer', 'desc', 'custPn', 'barcode', 'result']
    },

    FAI: {
      code: 'FAI', serialPrefix: 'FAI', serialPrefixAlt: { last: 'LAI' },
      title: L('首/末件檢驗報告', '首/末件检验报告', 'Báo cáo kiểm tra mẫu đầu/cuối', 'รายงานตรวจชิ้นแรก/ชิ้นสุดท้าย'),
      // One report = one check, as in the records: 檢驗時機 (開綫, 收綫, ...) and 檢驗時間 tell the
      // first piece from the last one.
      lotQtyKey: null, samples: 3,
      header: [
        { k: 'timing', l: L('檢驗時機', '检验时机', 'Thời điểm kiểm', 'จังหวะการตรวจ'), t: 'enum', src: 'select', req: true, opts: 'faiTiming' },
        { k: 'timingNote', l: L('其他', '其他', 'Khác', 'อื่นๆ'), t: 'text', src: 'input' },
        f(F.barcode, { l: L('條碼', '条码', 'Mã vạch', 'บาร์โค้ด') }),
        { k: 'inspTime', l: L('檢驗時間', '检验时间', 'Giờ kiểm', 'เวลาตรวจ'), t: 'time', src: 'preset', req: true },
        f(F.line, { l: L('線別', '线别', 'Chuyền', 'ไลน์') }), f(F.wo, { l: L('指令單號', '指令单号', 'Số lệnh SX', 'เลขใบสั่งผลิต') }), F.partNo,
        { k: 'inspDate', l: L('日期', '日期', 'Ngày', 'วันที่'), t: 'date', src: 'preset', req: true },
        F.model, F.custPn, F.result,
        // the current system calls this number 批號 (FAI-date-no.); on paper it is 存檔編號, and LOTNO is another field
        f(F.archiveNo, { k: 'lotNo' }), f(F.customer, { l: L('客戶', '客户', 'Khách hàng', 'ลูกค้า') }), f(F.desc, { l: PNAME }),
        // required since 2026-12-30; `last`: it is given after the readings, so it is the last one asked for
        { k: 'finalJudge', l: L('判定', '判定', 'Đánh giá', 'ผลตัดสิน'), t: 'enum', src: 'select', req: true, last: true, opts: 'finalJudge' },
        { k: 'resultNote', l: L('說明', '说明', 'Giải thích', 'คำอธิบาย'), t: 'text', src: 'input' },
        F.shift,
        { k: 'prodLot', l: same('LOTNO'), t: 'text', src: 'input' }
      ],
      blocks: [
        APPEAR_8,
        { k: 'abn', kind: 'actions', l: L('異常處理記錄', '异常处理记录', 'Xử lý bất thường', 'บันทึกการจัดการความผิดปกติ'),
          opts: 'abnAction', rows: 2 },
        { k: 'codes', kind: 'checks', l: L('外觀缺點', '外观缺点', 'Lỗi ngoại quan', 'ข้อบกพร่องภายนอก'), list: DEFECT_CODES }
      ],
      sign: [f(F.inspector, { l: L('檢查員', '检查员', 'Người kiểm', 'ผู้ตรวจ') }), { k: 'inspectorDate', l: L('日期', '日期', 'Ngày', 'วันที่'), t: 'date', src: 'preset' },
             F.reviewer, { k: 'reviewerDate', l: L('日期', '日期', 'Ngày', 'วันที่'), t: 'date', src: 'auto' },   // the day it was signed
             // written by hand beside the two printed signatures
             { k: 'prodConfirm', l: L('生產確認', '生产确认', 'Sản xuất xác nhận', 'ฝ่ายผลิตยืนยัน'), t: 'person', src: 'input', sign: true }],
      extra: ['shift', 'model', 'custPn', 'result']
    },

    FQC: {
      code: 'FQC', sampStd: 'ANSI/ASQC Z1.4', sampLabels: SAMP_L, serialPrefix: 'FQC',
      title: L('成品入庫檢驗報告', '成品入库检验报告', 'Báo cáo kiểm tra thành phẩm nhập kho', 'รายงานตรวจสินค้าสำเร็จรูปเข้าคลัง'),
      lotQtyKey: 'inspQty', samples: 5,   // 尺寸檢驗 3, 功能檢驗 5: readings()
      header: [
        F.archiveNo, F.customer, F.custCode, F.wo, F.partNo, F.custPn, f(F.desc, { l: PNAME }), f(F.reportDate, { l: L('日期', '日期', 'Ngày', 'วันที่') }), F.shift,
        { k: 'inspQty', l: L('報檢數', '报检数', 'SL báo kiểm', 'จำนวนส่งตรวจ'), t: 'int', src: 'input', req: true },
        { k: 'shortQty', l: L('短裝數', '短装数', 'SL thiếu', 'จำนวนขาด'), t: 'int', src: 'input' },
        { k: 'rejectQty', l: L('批退數', '批退数', 'SL trả lô', 'จำนวนตีกลับ'), t: 'int', src: 'input' },
        { k: 'actualQty', l: L('實際入庫數', '实际入库数', 'SL nhập kho thực', 'จำนวนเข้าคลังจริง'), t: 'int', src: 'auto', from: 'inspQty-shortQty-rejectQty' },
        F.barcode,
        { k: 'inNo', l: L('入庫單號', '入库单号', 'Số phiếu nhập kho', 'เลขใบรับเข้าคลัง'), t: 'text', src: 'input' },
        { k: 'salesNo', l: L('銷貨單號', '销货单号', 'Số phiếu bán hàng', 'เลขใบขาย'), t: 'text', src: 'input' },
        f(F.result, { l: JUDGE, opts: 'fqcResult' })
      ],
      blocks: [
        SAMPLING,
        APPEAR_8,
        { k: 'gp', kind: 'okng-ref', l: L('其他檢驗', '其他检验', 'Kiểm tra khác', 'การตรวจอื่นๆ'), rows: [
          { k: 'gp', l: L('GP判定', 'GP判定', 'Đánh giá GP', 'การตัดสิน GP'), ref: L('報告編號', '报告编号', 'Số báo cáo', 'เลขที่รายงาน'), yesno: true }
        ] },
        { k: 'otherNote', kind: 'note', l: L('其他事項', '其他事项', 'Mục khác', 'เรื่องอื่นๆ') }
      ],
      sign: [F.approver, F.reviewer, F.inspector],
      extra: ['shift', 'custCode', 'custPn', 'salesNo', '@ngMA', '@ngMI']
    }
  };

  T.OQC = JSON.parse(JSON.stringify(T.FQC));
  T.OQC.code = 'OQC'; T.OQC.serialPrefix = 'OQC'; T.OQC.samples = 6;
  T.OQC.title = L('成品出貨檢驗報告', '成品出货检验报告', 'Báo cáo kiểm tra xuất hàng', 'รายงานตรวจก่อนส่งสินค้า');
  T.OQC.lotQtyKey = 'inspQty';
  T.OQC.header = T.OQC.header.filter(function (h) { return h.k !== 'inNo'; });
  T.OQC.header.forEach(function (h) {
    if (h.k === 'wo') h.req = false;   // the exported OQC reports leave the work order empty
    if (h.k === 'inspQty') h.l = L('預計出貨數', '预计出货数', 'SL dự kiến xuất', 'จำนวนที่จะส่ง');
    if (h.k === 'actualQty') h.l = L('實際出貨數', '实际出货数', 'SL xuất thực', 'จำนวนส่งจริง');
  });
  // One shipment can mix two parts: the paper form has a second column for each of these.
  (function () {
    var two = { wo: 'wo2', partNo: 'partNo2', custPn: 'custPn2', desc: 'desc2' }, out = [];
    T.OQC.header.forEach(function (h) {
      out.push(h);
      if (two[h.k]) out.push(f(h, { k: two[h.k], req: false, from: h.from ? 'partNo2' : undefined,
        l: L(h.l.tw + '2', h.l.cn + '2', h.l.vi + ' 2', h.l.th + ' 2') }));
      if (h.k === 'reportDate') out.push({ k: 'shipDate', l: L('出貨日期', '出货日期', 'Ngày xuất hàng', 'วันที่ส่งสินค้า'), t: 'date', src: 'input', future: true });
    });
    T.OQC.header = out;
  })();
  T.OQC.extra = ['shift', 'shipDate', 'custCode', 'custPn', '@ngMA', '@ngMI', 'wo2', 'partNo2', 'desc2', 'custPn2'];

  /* How many readings the paper form has room for: measurements 3; the function table (forces, angles,
   * travel) 5 at FQC and 6 at OQC. GAP / STEP stand in that table too, with 5 at FQC and 3 at OQC. */
  function readings(proc, it) {
    if (proc !== 'FQC' && proc !== 'OQC') return T[proc].samples;
    var at = placed(proc, it);
    return at === 'gap' ? (proc === 'FQC' ? 5 : 3) : at === 'func' ? T[proc].samples : 3;
  }

  /* ---------- where an item of the standard stands on the form ----------
   * A place is one of the measurement tables below, or one printed check ('appear.a3', 'check.c6').
   * 'more' = the paper has no box for it: it is listed under the form (補充欄位). The first / last piece
   * report has a table for everything, so 'items' takes both kinds and there is no 'more'.
   * The rules were read off filled-in paper forms next to the SIP they were filled in from (2026-12-24):
   *  - GAP / STEP stand in the right half of 功能檢驗, never in 尺寸檢驗, whatever the SIP calls their category;
   *  - forces, angles and travel of the moving stand are 功能檢驗, also in a SIP without a category column;
   *  - a strength in kgf (screws, welded points) is 尺寸檢驗: the unit alone does not make it a function;
   *  - the gap between the feet and the table is 平整度, not a GAP.
   * What the rule cannot know the plant sets while importing: `place` of the item, which goes before the rule. */
  var AREA = {
    size: L('尺寸檢驗', '尺寸检验', 'Kiểm kích thước', 'ตรวจขนาด'), func: L('功能檢驗', '功能检验', 'Kiểm chức năng', 'ตรวจการทำงาน'), gap: L('功能檢驗 GAP／STEP', '功能检验 GAP／STEP', 'Kiểm chức năng GAP/STEP', 'ตรวจการทำงาน GAP/STEP'),
    dims: L('四、重要尺度的度量', '四、重要尺度的度量', 'IV. Đo kích thước quan trọng', '4) วัดขนาดสำคัญ'), torque: L('五、扭力檢測記錄', '五、扭力检测记录', 'V. Ghi lực siết', '5) บันทึกแรงบิด'),
    std: L('標準值', '标准值', 'Giá trị chuẩn', 'ค่ามาตรฐาน'), angle: L('角度', '角度', 'Góc', 'มุม'), screw: L('螺孔', '螺孔', 'Lỗ ren', 'รูเกลียว'), hard: L('硬度', '硬度', 'Độ cứng', 'ความแข็ง'), strong: L('強度', '强度', 'Độ bền', 'ความแข็งแรง'),
    items: L('檢驗項目', '检验项目', 'Hạng mục kiểm tra', 'รายการตรวจ'), more: L('補充欄位', '补充栏位', 'Mục bổ sung', 'ช่องเพิ่มเติม')
  };
  var CHECKS = { IQC: ['check', 'count.assy3', 'count.rohs', 'count.thirdParty'], IPQC: ['appear', 'docs.d7', 'docs.d8'], FAI: ['appear'], FQC: ['appear'], OQC: ['appear'] },
    TABLES = { IQC: ['std', 'angle', 'screw', 'hard', 'strong'], IPQC: ['dims', 'torque'], FAI: ['items'], FQC: ['size', 'func', 'gap'], OQC: ['size', 'func', 'gap'] };
  /* Every place of a report, in the order of the form: { k, l, kind: 'quant' | 'qual' | '' (both) }. */
  var PLACES = {};
  function places(proc) {
    if (PLACES[proc]) return PLACES[proc];
    var checks = [];
    CHECKS[proc].forEach(function (c) {
      var d = c.split('.');
      blockOf(proc, d[0]).rows.forEach(function (row) { if (!d[1] || d[1] === row.k) checks.push({ k: d[0] + '.' + row.k, l: cell(proc, d[0] + '.' + row.k).l, kind: 'qual' }); });
    });
    var tables = TABLES[proc].map(function (k) { return { k: k, l: AREA[k], kind: k === 'items' ? '' : 'quant' }; });
    return (PLACES[proc] = proc === 'FAI' ? tables.concat(checks) : checks.concat(tables, [{ k: 'more', l: AREA.more, kind: 'qual' }]));
  }
  function fits(proc, k, kind) { return places(proc).some(function (p) { return p.k === k && (!p.kind || p.kind === kind); }); }

  /* What a check of the form is about. A text that names one of them belongs there; one that names two or none is left
   * to the plant ("no shrinking, scratches or burrs" is not one check). */
  var PACK = { IQC: 'check.c6', IPQC: 'docs.d7', '': 'appear.a8' }, LABEL = { IQC: 'check.c8', IPQC: 'docs.d8' };
  var ABOUT = [
    [/包[裝装]/, PACK, 1], [/[條条][碼码]|[標标][簽籤签]|外箱[標标][識识]/, LABEL],
    [/毛[邊边刺]/, { IQC: 'check.c1', IPQC: 'appear.a1', FAI: 'appear.a1', '': 'appear.a1' }], [/刮[傷伤痕]|[划劃][傷伤]|[磕碰][傷伤]/, { IQC: 'check.c2', IPQC: 'appear.a6', FAI: 'appear.a5', '': 'appear.a5' }],
    [/油[污汙漬渍]|[髒脏][污汙]|水[漬渍]/, { IQC: 'check.c3', IPQC: 'appear.a2', FAI: 'appear.a2', '': 'appear.a2' }], [/[電电][鍍镀]/, { IQC: 'check.c4', IPQC: 'appear.a3', FAI: 'appear.a6', '': 'appear.a6' }],
    [/平[整面]度|[腳脚][墊垫].*([貼贴着著]地)/, { IPQC: 'appear.a5', '': 'appear.a7' }, 1], [/定位/, { IPQC: 'appear.a9', '': 'appear.a3' }], [/[變变]形/, { IQC: 'check.c5' }], [/牙孔|螺[紋纹]|[英公]制牙/, { IPQC: 'appear.a8' }],
    [/[組组][裝装]|[實实]配|^[組组]配/, { IQC: 'count.assy3', IPQC: 'appear.a4', '': 'appear.a4' }]
  ];
  // '' = FQC and OQC. 首/末件 has a table for every item of the standard: on paper assembly, flatness and packing are rows of it, only the surface goes to the 8 checks
  function on(at, proc) { return at[proc] || (proc === 'FQC' || proc === 'OQC' ? at[''] : '') || ''; }
  function exact(proc, it) {   // the item is the check itself, by name
    var n = plainName(it), hit = '';
    T[proc].blocks.forEach(function (b) { (Array.isArray(b.rows) ? b.rows : []).forEach(function (row) { if (!hit && row.m && row.m.test(n)) hit = b.k + '.' + row.k; }); });
    return hit;
  }
  function flat(v) { return visible(v).replace(/\s/g, ''); }
  function autoPlace(proc, it) {
    // a stored name starts with the balloon ('①A GAP ...'); on the import screen the balloon is still apart
    var no = flat(it.no), raw = String(it.name || ''), name = flat(no && raw.indexOf(it.no + ' ') === 0 ? raw.slice(String(it.no).length) : raw), group = flat(it.group);
    if (it.kind === 'qual') {
      var hit = exact(proc, { name: name }), rest = proc === 'FAI' ? 'items' : 'more', title = name.split(/[:：]/)[0]; if (hit) return hit;
      if (/包[裝装]|外箱/.test(group) || /^([單单][體体]|整[體体])包[裝装]$/.test(title)) return on(/[條条][碼码]|[標标][簽籤签識识]|外箱/.test(title + (/外箱/.test(group) ? group : '')) ? LABEL : PACK, proc) || rest;
      // the title names the check; where the SIP has no category column the group is that title. The text itself comes last
      var note = group === '圖面註記', said = note ? [name] : [title, group, name];
      for (var i = 0; i < said.length; i++) {
        var a = ABOUT.filter(function (x) { return x[0].test(said[i]); });
        // the writing next to a picture says little by itself ("burrs etc., screws missing ..."): only packing and flatness are safe
        if (a.length) return (a.length === 1 && (!note || a[0][2]) && on(a[0][1], proc)) || rest;
      }
      return rest;
    }
    if (proc === 'FAI') return 'items';
    var unit = it.unit || '', s = group + ' ' + name, feet = /平[整面]度|[腳脚][墊垫]/.test(name), force = /^(kgf?|n$|n[·.\-]?|g$)/i.test(unit) && !/重量/.test(group.replace(/[(（][^()（）]*[)）]/g, '') + ' ' + name);   // "功能(荧幕重量:3.5kg)" says what hangs on it, not that a weight is measured
    if (proc === 'IQC') return /硬度/.test(s) ? 'hard' : /[強强]度/.test(s) ? 'strong' : /[螺牙]/.test(s) ? 'screw' : unit === '°' || (/角度/.test(s) && !force) ? 'angle' : 'std';
    if (proc === 'IPQC') return force ? 'torque' : 'dims';
    if (!feet && (/gap|step|段差|[間间]隙/i.test(name) || /^[①-⑳][A-Z]$/.test(no))) return 'gap';
    if (/^功能(?!.*尺寸)/.test(group) || /行程|[前後后][傾倾仰推]|[左右]旋|高[低底]差|[插拔推拉]力|拆卸力/.test(s)) return 'func';
    // Tilt / Lift / Pivot / Swivel: the movement, but in a list of dimensions only the name of a part (Tilt 蓋)
    return /tilt|lift|pivot|swivel/i.test(s) && !/^[標标][注註]?.*尺寸/.test(group) ? 'func' : 'size';
  }
  /* The place in a standard: what the plant chose, else the rule. */
  function placeOf(proc, it) { return it.place && fits(proc, it.place, it.kind) ? it.place : autoPlace(proc, it); }
  /* The place in a report. The report keeps the place of each item from the day it was started; one from before that
   * (2026-12-24) goes by the rule for what is measured, and links a check only to the item of the same name, as it did then. */
  function placed(proc, it) { return it.place || it.kind !== 'qual' ? placeOf(proc, it) : exact(proc, it) || (proc === 'FAI' ? 'items' : 'more'); }

  /* What one layout ref stands for: { kind, path, l, ... }.
   * kind: field | samp | okng | yesno | have | score | auto | text | date | enum | stock | check
   * `na`: 不適用 is a third answer. */
  function cell(proc, ref) {
    if (!ref) return null;
    var tpl = T[proc];
    if (ref.charAt(0) === '@') return { kind: 'samp', key: ref.slice(1), l: tpl.sampLabels[ref.slice(1)], path: 'sampling.' + ref.slice(1) };
    var d = ref.indexOf('.');
    if (d < 0) { var fd = tpl.header.concat(tpl.sign).filter(function (x) { return x.k === ref; })[0]; return { kind: 'field', f: fd, l: fd.l, path: 'header.' + ref }; }
    var bk = ref.slice(0, d), key = ref.slice(d + 1), b = blockOf(proc, bk), out = { path: 'blocks.' + ref, blockKey: bk };
    function is(kind, l, more) { out.kind = kind; out.l = l; for (var k in more || {}) out[k] = more[k]; return out; }
    if (b.kind === 'note') return is('text', b.l, { long: true });
    if (b.kind === 'checks') return is('check', no(Number(key) + 1, b.list[Number(key)]), { idx: Number(key) });
    if (b.kind === 'actions') {
      if (key === 'action') return is('enum', b.l, { opts: b.opts });
      if (key === 'other') return is('text', L('其他', '其他', 'Khác', 'อื่นๆ'));
      var m = key.split('.'), al = ACT_L[m[2]], n = m[1] === '0' ? '' : String(Number(m[1]) + 1);
      return is(m[2] === 'due' || m[2] === 'done' ? 'date' : 'text', L(al.tw + n, al.cn + n, al.vi + (n && ' ' + n), al.th + (n && ' ' + n)));
    }
    if (bk === 'fiveS' && (key === 'total' || key === 'grade')) {
      out.path = 'blocks.fiveS' + (key === 'total' ? 'Total' : 'Grade');
      return is('auto', key === 'total' ? L('實際得分', '实际得分', 'Điểm thực tế', 'คะแนนที่ได้') : L('評比結果', '评比结果', 'Kết quả xếp loại', 'ผลการประเมิน'));
    }
    if (bk === 'remark' && key === 'ngRate') { out.path = 'blocks.ngRate'; return is('auto', L('不良率 %', '不良率 %', 'Tỷ lệ lỗi %', 'อัตราเสีย %'), { num: true }); }
    var ex = (b.extras || []).filter(function (x) { return x.k === key; })[0];
    if (ex) return is(ex.t, ex.l);
    var i = -1, row = null;
    b.rows.forEach(function (x, j) { if (x.k === key || x.k + 'Ref' === key || x.k + 'Desc' === key) { i = j; row = x; } });
    if (row.k !== key) return is('text', key === row.k + 'Ref' ? row.ref : row.desc);
    return is(b.kind === 'score' ? 'score' : b.kind === 'yesno-desc' ? 'have' : b.kind === 'yesno' || row.yesno ? 'yesno' : 'okng',
              bk === 'fiveS' || bk === 'docs' || bk === 'extra' ? no(i + 1, row.l) : row.l, { na: b.kind === 'okng-na', row: row });
  }
  function blockOf(proc, k) { return T[proc].blocks.filter(function (x) { return x.k === k; })[0]; }

  /* Fields of the record the paper form has no place for: kept, never shown (2026-12-18). */
  function beside(r) { return { extra: T[r.process].extra }; }
  function sampStd(proc) { return T[proc].sampStd; }

  /* Text without the characters nobody can see. Many SIPs write "整機" with a DEL (U+007F) in the middle, and what was saved
   * before 2026-12-30 still holds it: the import takes it out (sip.js), and where names are compared (here, stddiff.js) both
   * sides go through this. Tab and line ends stay, they are blanks. Never for what a report stores: its hash would change. */
  function visible(v) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, ''); }
  /* Name of an item without its number and blanks, to find it on the form (`m`). */
  function plainName(it) { return visible(it.name).replace(/^\s*\d+\s*[.、]\s*/, '').replace(/\s/g, ''); }

  var OPTS = {
    lotResult: [L('合格', '合格', 'Đạt', 'ผ่าน'), L('批退', '批退', 'Trả lô', 'ตีกลับ'), L('特採', '特采', 'Chấp nhận đặc biệt', 'ยอมรับพิเศษ'), L('全檢', '全检', 'Kiểm 100%', 'ตรวจ 100%')],
    iqcResult: [L('合格', '合格', 'Đạt', 'ผ่าน'), L('特採', '特采', 'Chấp nhận đặc biệt', 'ยอมรับพิเศษ'), L('全檢', '全检', 'Kiểm 100%', 'ตรวจ 100%'), L('退貨', '退货', 'Trả hàng', 'คืนสินค้า')],
    fqcResult: [L('合格', '合格', 'Đạt', 'ผ่าน'), L('批退', '批退', 'Trả lô', 'ตีกลับ'), L('特採', '特采', 'Chấp nhận đặc biệt', 'ยอมรับพิเศษ')],
    finalJudge: [L('合格', '合格', 'Đạt', 'ผ่าน'), L('不合格', '不合格', 'Không đạt', 'ไม่ผ่าน')],
    shift: [L('日班', '白班', 'Ca ngày', 'กะกลางวัน'), L('中班', '中班', 'Ca chiều', 'กะบ่าย'), L('夜班', '夜班', 'Ca đêm', 'กะกลางคืน')],
    faiTiming: [L('開綫', '开线', 'Mở chuyền', 'เปิดไลน์'), L('收綫', '收线', 'Đóng chuyền', 'ปิดไลน์'), L('換綫', '换线', 'Đổi chuyền', 'เปลี่ยนไลน์'),
                L('換料或更改', '换料或更改', 'Đổi liệu/thay đổi', 'เปลี่ยนวัสดุ/แก้ไข'), L('異常改善後', '异常改善后', 'Sau cải tiến bất thường', 'หลังแก้ไขความผิดปกติ'), L('其他', '其他', 'Khác', 'อื่นๆ')],
    abnAction: [L('特採', '特采', 'Chấp nhận đặc biệt', 'ยอมรับพิเศษ'), L('批退', '批退', 'Trả lô', 'ตีกลับ'), L('返工/返修', '返工/返修', 'Làm lại/sửa', 'แก้ไขงาน'), L('其他', '其他', 'Khác', 'อื่นๆ')]
  };

  // Stored value per option; a list without an entry here stores the option's index.
  var VALS = { lotResult: ['pass', 'reject', 'special', 'full'], iqcResult: ['pass', 'special', 'full', 'reject'], fqcResult: ['pass', 'reject', 'special'], shift: ['日班', '中班', '夜班'], finalJudge: ['ok', 'ng'] };
  function optValue(opts, i) { return VALS[opts] ? VALS[opts][i] : String(i); }
  function optLabel(opts, v) {
    var list = OPTS[opts] || [];
    for (var i = 0; i < list.length; i++) if (optValue(opts, i) === String(v)) return list[i];
    return /^(iqc|fqc)Result$/.test(opts) ? optLabel('lotResult', v) : null;   // a saved report may hold an answer the form no longer offers
  }

  var api = { T: T, readings: readings, AREA: AREA, places: places, autoPlace: autoPlace, placeOf: placeOf, placed: placed, cell: cell, beside: beside, sampStd: sampStd, blockOf: blockOf, visible: visible, plainName: plainName, OPTS: OPTS, VALS: VALS, optValue: optValue, optLabel: optLabel, DEFECT_CODES: DEFECT_CODES, L: L, PROCESSES: ['IQC', 'IPQC', 'FAI', 'FQC', 'OQC'] };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.QcTemplates = api;
})(typeof window !== 'undefined' ? window : this);
