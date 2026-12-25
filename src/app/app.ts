import { Component, inject, signal, computed } from '@angular/core';
import { AbstractControl, FormBuilder, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { DomSanitizer } from '@angular/platform-browser';

function noWhitespaceValidator(control: AbstractControl): ValidationErrors | null {
  return control.value?.trim() ? null : { whitespace: true };
}

function phoneValidator(control: AbstractControl): ValidationErrors | null {
  const phone = String(control.value ?? '').replace(/\s/g, '');
  if (!phone) return null;
  return /^\d{7,12}$/.test(phone) ? null : { invalidPhone: true };
}

@Component({
  selector: 'app-root',
  imports: [ReactiveFormsModule, DecimalPipe],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App {
  private readonly googleScriptUrl =
    'https://script.google.com/macros/s/AKfycbxKfRjLs-4UoSw2FYwbt16bnFbGfrFzjw3mjhJceA2Xtb0LBp3gy6OuohMZCCapzqO9/exec';

  private fb = inject(FormBuilder);
  private sanitizer = inject(DomSanitizer);

  readonly isSubmitting = signal(false);
  readonly submissionMessage = signal('');
  readonly selectedImage = signal<File | null>(null);
  readonly imagePreview = signal<string | null>(null);
  readonly imageError = signal('');
  readonly locationLoading = signal(false);
  readonly locationError = signal('');
  readonly locationCoordinates = signal<{ latitude: number; longitude: number } | null>(null);

  // رابط الخريطة الصغيرة
  readonly mapUrl = computed(() => {
    const location = this.locationCoordinates();
    if (!location) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(
      `https://maps.google.com/maps?q=${location.latitude},${location.longitude}&z=17&hl=ar&output=embed`
    );
  });

  reportForm = this.fb.nonNullable.group({
    fullName: ['', [Validators.required, Validators.minLength(3), noWhitespaceValidator]],
    countryCode: ['+20', Validators.required],
    phone: ['', [Validators.required, phoneValidator]],
    description: ['', [
      Validators.required,
      Validators.minLength(10),
      Validators.maxLength(1000),
      noWhitespaceValidator
    ]]
  });

  // ========= الصورة =========

  onImageSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // عشان تقدر تختار نفس الصورة تاني
    if (!file) return;

    this.clearImage();
    this.submissionMessage.set('');

    if (!['image/png', 'image/jpeg'].includes(file.type)) {
      this.imageError.set('من فضلك ارفع صورة PNG أو JPG.');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.imageError.set('حجم الصورة لازم ميزيدش عن 5 ميجابايت.');
      return;
    }

    this.selectedImage.set(file);
    this.imagePreview.set(URL.createObjectURL(file));
  }

  clearImage(): void {
    const preview = this.imagePreview();
    if (preview) URL.revokeObjectURL(preview);
    this.imagePreview.set(null);
    this.selectedImage.set(null);
    this.imageError.set('');
  }

  private fileToBase64(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve((reader.result as string).split(',')[1]);
      reader.onerror = () => reject(new Error('Failed to read image file.'));
      reader.readAsDataURL(file);
    });
  }

  // ========= الموقع =========

  getCurrentLocation(): void {
    if (!navigator.geolocation) {
      this.locationError.set('المتصفح بتاعك مش بيدعم تحديد الموقع.');
      return;
    }

    if (this.locationLoading()) return;

    this.locationLoading.set(true);
    this.locationError.set('');

    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        this.locationCoordinates.set({ latitude: coords.latitude, longitude: coords.longitude });
        this.locationLoading.set(false);
      },
      (error) => {
        const messages: Record<number, string> = {
          [error.PERMISSION_DENIED]: 'تم رفض إذن الموقع. اسمح للمتصفح بالوصول لموقعك.',
          [error.POSITION_UNAVAILABLE]: 'موقعك الحالي غير متاح.',
          [error.TIMEOUT]: 'تحديد الموقع أخد وقت طويل. حاول تاني.'
        };
        this.locationError.set(messages[error.code] ?? 'حصلت مشكلة أثناء تحديد موقعك.');
        this.locationLoading.set(false);
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    );
  }

  // ========= الإرسال =========

  async submitReport(): Promise<void> {
    this.submissionMessage.set('');
    this.reportForm.markAllAsTouched();

    const image = this.selectedImage();
    const location = this.locationCoordinates();

    if (this.reportForm.invalid || !image || !location || this.isSubmitting()) return;

    this.isSubmitting.set(true);

    try {
      const form = this.reportForm.getRawValue();
      const localPhone = form.phone.replace(/\s/g, '').replace(/^0/, '');

      const reportData = {
        name: form.fullName.trim(),
        whatsapp: `${form.countryCode}${localPhone}`,
        description: form.description.trim(),
        latitude: location.latitude,
        longitude: location.longitude,
        imageBase64: await this.fileToBase64(image),
        imageMimeType: image.type,
        imageFileName: image.name
      };

      const response = await fetch(this.googleScriptUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
        body: JSON.stringify(reportData)
      });

      const result = await response.json();
      if (!result.success) throw new Error(result.message);

      this.reportForm.reset();
      this.clearImage();
      this.locationCoordinates.set(null);
      this.submissionMessage.set(
        result.imageStatus.startsWith('Failed')
          ? 'البلاغ اتسجل، بس الصورة متحفظتش.'
          : 'تم إرسال البلاغ بنجاح ✓'
      );
    } catch (error) {
      console.error('Report submission error:', error);
      this.submissionMessage.set('معرفناش نتأكد إن البلاغ وصل. راجع الاتصال قبل ما تبعت تاني.');
    } finally {
      this.isSubmitting.set(false);
    }
  }
}