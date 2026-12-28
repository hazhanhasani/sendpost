import test from 'node:test';
import assert from 'node:assert/strict';
import {faField,faValue,faRole,faReadinessDetail} from '../web/fa-localization.js';
test('technical table labels, role and enums are translated without changing identifiers',()=>{
 assert.equal(faField('input_microusd_per_million_tokens'),'هزینه ورودی هر میلیون توکن (میکرودلار)');
 assert.equal(faField('planVersionId'),'شناسه نسخه پلن');
 assert.equal(faRole('super_admin'),'مدیر ارشد');
 assert.equal(faValue('roles','writer,editor'),'نویسنده، ویراستار');
 assert.equal(faValue('publication_mode','approval'),'پس از تأیید');
 assert.equal(faField('mode'),'حالت انتشار');assert.equal(faValue('mode','manual'),'دستی');assert.equal(faValue('mode','automatic'),'خودکار');
 assert.equal(faValue('state','pending_verification'),'در انتظار بررسی');
 assert.equal(faValue('name','schedule_planning','admin-system'),'برنامه‌ریزی تقویم');
 assert.equal(faValue('id','gpt-6-luna'),null);
 assert.equal(faValue('body','Hello world'),null);
 assert.equal(faValue('name','A custom plan'),null);
});
test('readiness descriptions translate exact server evidence including dynamic states',()=>{
 assert.equal(faReadinessDetail('Database, Redis and worker heartbeat ready'),'پایگاه داده، ردیس و سرویس پردازش آماده‌اند.');
 assert.equal(faReadinessDetail('Stars: disabled; standalone BluePal: enabled; outbound refunds not certified'),'استارز: غیرفعال؛ بلوپال وب: فعال؛ بازپرداخت مستقیم تأیید نشده است.');
 assert.equal(faReadinessDetail('Owner AI gate: catalog_unavailable'),'موتور هوش مصنوعی: فهرست مدل‌ها در دسترس نیست یا نیاز به تازه‌سازی دارد.');
 assert.equal(faReadinessDetail('Volume: missing; scanner: unavailable; decoder: ready; recovery: blocked'),'فضای ذخیره‌سازی: موجود نیست؛ اسکنر: در دسترس نیست؛ رمزگشا: آماده؛ بازیابی: مسدود.');
});
