import { apiClients } from '../clients/apiClient';

export interface CleanupTask {
  description: string;
  execute: () => Promise<void>;
}

/**
 * LIFO TeardownRegistry: deletes created child resources before parent resources
 * to respect foreign-key constraints and leave the live database clean.
 */
export class TeardownRegistry {
  private tasks: CleanupTask[] = [];

  public register(taskOrDescription: CleanupTask | string, execute?: () => Promise<void>): void {
    if (typeof taskOrDescription === 'string') {
      if (execute) {
        this.tasks.push({ description: taskOrDescription, execute });
      }
    } else {
      this.tasks.push(taskOrDescription);
    }
  }

  public registerUserDeactivate(userId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/admin/users/${userId}`, async () => {
      await apiClients.admin.delete(`/api/v1/admin/users/${userId}`, { token: adminToken });
    });
  }

  public registerRole(roleId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/roles/${roleId}`, async () => {
      await apiClients.rbac.delete(`/api/v1/roles/${roleId}`, { token: adminToken });
    });
  }

  public registerRolePermission(roleId: number | string, permissionId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/roles/${roleId}/permissions/${permissionId}`, async () => {
      await apiClients.rbac.delete(`/api/v1/roles/${roleId}/permissions/${permissionId}`, { token: adminToken });
    });
  }

  public registerBranch(branchId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/branches/${branchId}`, async () => {
      await apiClients.org.delete(`/api/v1/branches/${branchId}`, { token: adminToken });
    });
  }

  public registerClinic(clinicId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/clinics/${clinicId}`, async () => {
      await apiClients.org.delete(`/api/v1/clinics/${clinicId}`, { token: adminToken });
    });
  }

  public registerTemplate(templateId: number | string, token: string): void {
    this.register(`DELETE /api/v1/templates/${templateId}`, async () => {
      await apiClients.template.delete(`/api/v1/templates/${templateId}`, { token });
    });
  }

  public registerTemplateSection(sectionId: number | string, token: string): void {
    this.register(`DELETE /api/v1/templates/sections/${sectionId}`, async () => {
      await apiClients.template.delete(`/api/v1/templates/sections/${sectionId}`, { token });
    });
  }

  public registerTemplateQuestion(questionId: number | string, token: string): void {
    this.register(`DELETE /api/v1/templates/questions/${questionId}`, async () => {
      await apiClients.template.delete(`/api/v1/templates/questions/${questionId}`, { token });
    });
  }

  public registerMedicalRecord(recordId: number | string, token: string): void {
    this.register(`DELETE /api/v1/medical-records/${recordId}`, async () => {
      await apiClients.medrec.delete(`/api/v1/medical-records/${recordId}`, { token });
    });
  }

  public registerLesionEpisode(episodeId: number | string, token: string): void {
    this.register(`DELETE /api/v1/lesion-episodes/${episodeId}`, async () => {
      await apiClients.lesion.delete(`/api/v1/lesion-episodes/${episodeId}`, { token });
    });
  }

  public registerLesionLocation(locationId: number | string, token: string): void {
    this.register(`DELETE /api/v1/lesion-locations/${locationId}`, async () => {
      await apiClients.lesion.delete(`/api/v1/lesion-locations/${locationId}`, { token });
    });
  }

  public registerLesionPhoto(photoId: number | string, token: string): void {
    this.register(`DELETE /api/v1/lesion-photos/${photoId}`, async () => {
      await apiClients.lesion.delete(`/api/v1/lesion-photos/${photoId}`, { token });
    });
  }

  public registerLesionDetail(detailId: number | string, token: string, recordType?: string): void {
    const path = recordType
      ? `/api/v1/lesion-details/${recordType}/${detailId}`
      : `/api/v1/lesion-details/${detailId}`;
    this.register(`DELETE ${path}`, async () => {
      await apiClients.lesion.delete(path, { token });
    });
  }

  public registerAttachment(attachmentId: number | string, token: string): void {
    this.register(`DELETE /api/v1/attachments/${attachmentId}`, async () => {
      await apiClients.prescriptionMedia.delete(`/api/v1/attachments/${attachmentId}`, { token });
    });
  }

  public registerAnswerImage(answerImageId: number | string, token: string): void {
    this.register(`DELETE /api/v1/answer-images/${answerImageId}`, async () => {
      await apiClients.template.delete(`/api/v1/answer-images/${answerImageId}`, { token });
    });
  }

  public registerNotification(notificationId: number | string, token: string): void {
    this.register(`DELETE /api/v1/notifications/${notificationId}`, async () => {
      await apiClients.prescriptionMedia.delete(`/api/v1/notifications/${notificationId}`, { token });
    });
  }

  public registerMedicine(medicineId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/medicines/${medicineId}`, async () => {
      await apiClients.catalog.delete(`/api/v1/medicines/${medicineId}`, { token: adminToken });
    });
  }

  public registerTestType(testTypeId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/test-types/${testTypeId}`, async () => {
      await apiClients.catalog.delete(`/api/v1/test-types/${testTypeId}`, { token: adminToken });
    });
  }

  public registerWhealCharacteristic(characteristicId: number | string, adminToken: string): void {
    this.register(`DELETE /api/v1/wheal-characteristics/${characteristicId}`, async () => {
      await apiClients.catalog.delete(`/api/v1/wheal-characteristics/${characteristicId}`, { token: adminToken });
    });
  }

  public registerStimulationTestResult(resultId: number | string, token: string): void {
    this.register(`DELETE /api/v1/stimulation-test-results/${resultId}`, async () => {
      await apiClients.clinical.delete(`/api/v1/stimulation-test-results/${resultId}`, { token });
    });
  }

  public async cleanupAll(): Promise<void> {
    const reversed = [...this.tasks].reverse();
    this.tasks = [];

    for (const task of reversed) {
      try {
        await task.execute();
      } catch (err) {
        console.warn(`[TEARDOWN WARNING] Failed "${task.description}":`, err);
      }
    }
  }
}
