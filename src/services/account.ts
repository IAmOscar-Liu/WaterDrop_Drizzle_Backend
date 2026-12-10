import { randomUUID } from "node:crypto";
import { saveWithAccountAvatar } from "./accountAvatar";
import { prepareSellerRegistration, sendRegistrationVerification } from "./accountEmailVerification";
import * as schema from "../db/schema";
import { CustomError, handleServiceError } from "../lib/error";
import {
  completeAccountProfile,
  changeAccountPassword,
  createAccount,
  getAccountByEmailAndPassword,
  getAccountById,
  isAccountAdmin,
  updateAccount,
  listAccounts,
  ListAccountsParams,
  updateAccountLastLogin,
  assignAccountParent,
  listAccountEmployees,
  createSubAccount,
  assertSubAccountCreateAccess,
  softDeleteAccount,
  CreateSubAccountInput,
} from "../repository/account";
import { ServiceResponse } from "../type/general";
import { validatePassword, validateRealName, validateCellPhone } from "../lib/accountProfile";

class AdminService {
  async completeProfile(accountId: string, profile: Parameters<typeof completeAccountProfile>[1]) {
    try { return { success: true as const, data: await completeAccountProfile(accountId, profile) }; }
    catch (error) { return handleServiceError(error); }
  }

  async createSubAccount(requesterId: string, input: CreateSubAccountInput, avatar?: Express.Multer.File) {
    try {
      if (avatar) await assertSubAccountCreateAccess(requesterId, input);
      const id = randomUUID();
      const data = await saveWithAccountAvatar(id, avatar, (url) => createSubAccount(requesterId, input,
        url ? { id, avatar_url: url } : undefined));
      return { success: true as const, data };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async deleteAccount(requesterId: string, targetAccountId: string) {
    try {
      return {
        success: true as const,
        data: await softDeleteAccount(requesterId, targetAccountId),
      };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async createAdminAccount(
    accountData: schema.NewAccount,
    ip: string = "unknown",
    avatar?: Express.Multer.File,
  ): Promise<ServiceResponse<Awaited<ReturnType<typeof createAccount>>>> {
    try {
      const page = await prepareSellerRegistration(ip);
      const id = randomUUID();
      let account = await saveWithAccountAvatar(id, avatar, (url) => createAccount({ ...accountData,
        ...(url ? { id, avatar_url: url } : {}) }));
      account = await updateAccountLastLogin(account.id, account.credentialVersion);
      await sendRegistrationVerification(account.id, account.credentialVersion, page);
      return { success: true, data: account };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async getAdminAccountByEmailAndPassword(
    email: string,
    password: string,
    adminOnly = false,
  ): Promise<
    ServiceResponse<Awaited<ReturnType<typeof getAccountByEmailAndPassword>>>
  > {
    try {
      let account = await getAccountByEmailAndPassword(email, password); // Replace with real data fetching logic
      if (adminOnly && account.role !== "admin") throw new CustomError("Platform administrator access required", 403, "ADMIN_ROLE_REQUIRED");
      account = await updateAccountLastLogin(account.id, account.credentialVersion);
      return { success: true, data: account };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async getAdminAccountById(
    accountId: string,
    requesterId: string,
  ): Promise<ServiceResponse<Awaited<ReturnType<typeof getAccountById>>>> {
    try {
      if (!requesterId || (requesterId !== accountId && !(await isAccountAdmin(requesterId)))) {
        throw new CustomError("You are not authorized to view this account", 403);
      }
      const account = await getAccountById(accountId); // Replace with real data fetching logic
      if (account) {
        return { success: true, data: account };
      } else {
        return {
          success: false,
          statusCode: 404,
          message: "account not found",
        };
      }
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async updateAdminAccount({
    accountId,
    update,
    avatar,
  }: {
    accountId: string;
    update: Parameters<typeof updateAccount>[1];
    avatar?: Express.Multer.File;
  }): Promise<ServiceResponse<Awaited<ReturnType<typeof updateAccount>>>> {
    try {
      if (avatar) await getAccountById(accountId);
      const account = await saveWithAccountAvatar(accountId, avatar,
        (url) => updateAccount(accountId, { ...update, ...(url ? { avatar_url: url } : {}) }));
      if (account) {
        return { success: true, data: account };
      } else {
        return {
          success: false,
          statusCode: 404,
          message: "account not found",
        };
      }
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async changeAdminAccountPassword({
    accountId,
    oldPassword,
    newPassword,
  }: {
    accountId: string;
    oldPassword: string;
    newPassword: string;
  }): Promise<
    ServiceResponse<Awaited<ReturnType<typeof changeAccountPassword>>>
  > {
    try {
      const account = await changeAccountPassword(
        accountId,
        oldPassword,
        newPassword,
      ); // Replace with real data fetching logic
      if (account) {
        return { success: true, data: account };
      } else {
        return {
          success: false,
          statusCode: 404,
          message: "account not found",
        };
      }
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async listAdminAccounts(
    params: ListAccountsParams,
  ): Promise<ServiceResponse<Awaited<ReturnType<typeof listAccounts>>>> {
    try {
      const accounts = await listAccounts(params); // Replace with real data fetching logic
      return { success: true, data: accounts };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async assignAccountParent(
    accountId: string,
    parentId: string,
  ): Promise<ServiceResponse<Awaited<ReturnType<typeof assignAccountParent>>>> {
    try {
      const account = await assignAccountParent(accountId, parentId);
      return { success: true, data: account };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  async listAccountEmployees(
    accountId: string,
  ): Promise<
    ServiceResponse<Awaited<ReturnType<typeof listAccountEmployees>>>
  > {
    try {
      const employees = await listAccountEmployees(accountId);
      return { success: true, data: employees };
    } catch (error) {
      return handleServiceError(error);
    }
  }

  /**
   * Validates a password to ensure it meets complex security requirements.
   * - At least 8 characters long
   * - At least one uppercase letter
   * - At least one lowercase letter
   * - At least one number
   * - At least one special character
   *
   * @param password The password string to validate.
   * @returns {boolean} True if the password is valid, false otherwise.
   */
  validatePassword = validatePassword;
  validateRealName = validateRealName;
  validateCellPhone = validateCellPhone;
}

export default new AdminService();
