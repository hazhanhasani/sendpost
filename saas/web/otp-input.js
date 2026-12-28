// Canonicalize only the three decimal alphabets used in the supported locales.
// The API continues to receive exactly six ASCII digits and validates TOTP itself.
export const otpInputPattern='[0-9۰-۹٠-٩]{6}';
export function normalizeOtp(value){
 if(typeof value!=='string'||value.length!==6)return null;
 const ascii=value.replace(/[۰-۹]/g,d=>String(d.charCodeAt(0)-0x06f0)).replace(/[٠-٩]/g,d=>String(d.charCodeAt(0)-0x0660));
 return /^[0-9]{6}$/.test(ascii)?ascii:null;
}
