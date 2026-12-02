import { Router } from "express";
import controller from "../../controller/userConsent";
import isAuth from "../../middleware/isAuth";
import isAdmin from "../../middleware/isAdmin";
import { adminValidation } from "../../middleware/admin";
import { uploadConsentHtml } from "../../middleware/admin/userConsent";
import validateZod from "../../middleware/validateZod";

const router = Router();
const v = adminValidation.userConsent;
router.use(isAuth, isAdmin);
router.get("/", controller.current);
router.get("/versions", validateZod({ query: v.listQuery }), controller.list);
router.post("/versions", uploadConsentHtml, validateZod({ body: v.uploadBody }), controller.upload);
router.get("/versions/:id", validateZod({ params: v.idParams }), controller.detail);
router.get("/versions/:id/preview", validateZod({ params: v.idParams }), controller.preview);
router.post("/versions/:id/publish", validateZod({ params: v.idParams, body: v.publishBody }), controller.publish);
router.put("/enforcement", validateZod({ body: v.enforcementBody }), controller.enforcement);
export default router;

/**
 * @swagger
 * {
 *   "components": {
 *     "schemas": {
 *       "ConsentVersion": {
 *         "type": "object",
 *         "properties": {
 *           "id": {
 *             "type": "string",
 *             "format": "uuid"
 *           },
 *           "policyKey": {
 *             "type": "string",
 *             "enum": [
 *               "user-consent"
 *             ]
 *           },
 *           "version": {
 *             "type": "string"
 *           },
 *           "title": {
 *             "type": "string"
 *           },
 *           "locale": {
 *             "type": "string",
 *             "enum": [
 *               "zh-TW"
 *             ]
 *           },
 *           "documentUrl": {
 *             "type": "string",
 *             "format": "uri",
 *             "nullable": true,
 *             "description": "Null until published. No draft storage URL or encryption key is exposed."
 *           },
 *           "documentSha256": {
 *             "type": "string",
 *             "pattern": "^[a-f0-9]{64}$"
 *           },
 *           "byteSize": {
 *             "type": "integer"
 *           },
 *           "contentType": {
 *             "type": "string"
 *           },
 *           "createdAt": {
 *             "type": "string",
 *             "format": "date-time"
 *           },
 *           "publishedAt": {
 *             "type": "string",
 *             "format": "date-time",
 *             "nullable": true
 *           },
 *           "createdByAccountId": {
 *             "type": "string",
 *             "format": "uuid",
 *             "nullable": true
 *           },
 *           "publishedByAccountId": {
 *             "type": "string",
 *             "format": "uuid",
 *             "nullable": true
 *           }
 *         }
 *       },
 *       "ConsentPolicy": {
 *         "type": "object",
 *         "properties": {
 *           "policyRevision": {
 *             "type": "integer",
 *             "minimum": 0
 *           },
 *           "enforcementEnabled": {
 *             "type": "boolean"
 *           },
 *           "currentVersion": {
 *             "allOf": [
 *               {
 *                 "$ref": "#/components/schemas/ConsentVersion"
 *               }
 *             ],
 *             "nullable": true
 *           }
 *         }
 *       }
 *     }
 *   },
 *   "paths": {
 *     "/api/admin/user-consent": {
 *       "get": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Get user consent policy",
 *         "description": "Returns the current published version, policy revision and enforcement state. Metadata is not cached.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "$ref": "#/components/schemas/ConsentPolicy"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         }
 *       }
 *     },
 *     "/api/admin/user-consent/versions": {
 *       "get": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "List consent versions",
 *         "description": "Lists draft and published versions without document bytes, storage keys or encryption keys.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "type": "object",
 *                       "properties": {
 *                         "versions": {
 *                           "type": "array",
 *                           "items": {
 *                             "$ref": "#/components/schemas/ConsentVersion"
 *                           }
 *                         },
 *                         "page": {
 *                           "type": "integer"
 *                         },
 *                         "limit": {
 *                           "type": "integer"
 *                         },
 *                         "total": {
 *                           "type": "integer"
 *                         },
 *                         "totalPages": {
 *                           "type": "integer"
 *                         }
 *                       }
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         },
 *         "parameters": [
 *           {
 *             "in": "query",
 *             "name": "page",
 *             "schema": {
 *               "type": "integer",
 *               "minimum": 1,
 *               "default": 1
 *             }
 *           },
 *           {
 *             "in": "query",
 *             "name": "limit",
 *             "schema": {
 *               "type": "integer",
 *               "minimum": 1,
 *               "maximum": 100,
 *               "default": 20
 *             }
 *           },
 *           {
 *             "in": "query",
 *             "name": "status",
 *             "schema": {
 *               "type": "string",
 *               "enum": [
 *                 "draft",
 *                 "published"
 *               ]
 *             }
 *           }
 *         ]
 *       },
 *       "post": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Upload an HTML consent draft",
 *         "description": "Uploads a UTF-8 .html document of at most 2 MiB. Document must be complete and self-contained; external-resource elements and embedded frames/forms are rejected. Scripts, inline event handlers and javascript: URLs are rejected. Flutter injects reading-completion behavior; upload text and CSS only. HTML is encrypted in the existing R2 bucket under consent/. Upload alone never changes the current policy. Document bytes and identity are immutable.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "$ref": "#/components/schemas/ConsentVersion"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           },
 *           "413": {
 *             "description": "HTML exceeds 2 MiB."
 *           }
 *         },
 *         "requestBody": {
 *           "required": true,
 *           "content": {
 *             "multipart/form-data": {
 *               "schema": {
 *                 "type": "object",
 *                 "required": [
 *                   "file",
 *                   "version",
 *                   "title"
 *                 ],
 *                 "properties": {
 *                   "file": {
 *                     "type": "string",
 *                     "format": "binary"
 *                   },
 *                   "version": {
 *                     "type": "string",
 *                     "minLength": 1,
 *                     "maxLength": 80,
 *                     "pattern": "^[A-Za-z0-9._-]+$"
 *                   },
 *                   "title": {
 *                     "type": "string",
 *                     "minLength": 1,
 *                     "maxLength": 200
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         }
 *       }
 *     },
 *     "/api/admin/user-consent/versions/{id}": {
 *       "get": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Get consent version metadata",
 *         "description": "Includes publication metadata; no storage key or encryption key is exposed. Preview is a separate authenticated HTML endpoint.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "$ref": "#/components/schemas/ConsentVersion"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         },
 *         "parameters": [
 *           {
 *             "in": "path",
 *             "name": "id",
 *             "required": true,
 *             "schema": {
 *               "type": "string",
 *               "format": "uuid"
 *             }
 *           }
 *         ]
 *       }
 *     },
 *     "/api/admin/user-consent/versions/{id}/preview": {
 *       "get": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Preview a consent document",
 *         "description": "Authenticated HTML preview for the admin FE. Supply the admin bearer token; a bare new-tab URL without authentication will not work. Content is no-store, sandboxed and scripts are disabled. Use an authenticated fetch and sandboxed iframe/Blob preview. A preview does not publish or activate the draft.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Verified UTF-8 HTML.",
 *             "content": {
 *               "text/html": {
 *                 "schema": {
 *                   "type": "string"
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         },
 *         "parameters": [
 *           {
 *             "in": "path",
 *             "name": "id",
 *             "required": true,
 *             "schema": {
 *               "type": "string",
 *               "format": "uuid"
 *             }
 *           }
 *         ]
 *       }
 *     },
 *     "/api/admin/user-consent/versions/{id}/publish": {
 *       "post": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Publish a consent version",
 *         "description": "Verifies document hash, uploads immutable HTML to R2, then atomically switches the policy and increments revision. When enforcement is enabled, all users without acceptance of this version must agree. Same-current-version retries are idempotent. Historical published versions cannot be reactivated; create a new version to correct/rollback content. A stale expectedPolicyRevision returns CONSENT_POLICY_CHANGED.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "$ref": "#/components/schemas/ConsentPolicy"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         },
 *         "requestBody": {
 *           "required": true,
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "additionalProperties": false,
 *                 "required": [
 *                   "expectedPolicyRevision"
 *                 ],
 *                 "properties": {
 *                   "expectedPolicyRevision": {
 *                     "type": "integer",
 *                     "minimum": 0
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         },
 *         "parameters": [
 *           {
 *             "in": "path",
 *             "name": "id",
 *             "required": true,
 *             "schema": {
 *               "type": "string",
 *               "format": "uuid"
 *             }
 *           }
 *         ]
 *       }
 *     },
 *     "/api/admin/user-consent/enforcement": {
 *       "put": {
 *         "tags": [
 *           "User Consent"
 *         ],
 *         "summary": "Enable or disable App consent enforcement",
 *         "description": "Initially disabled for Flutter rollout compatibility. Enabling requires a published version. Admin APIs, callbacks and jobs are unaffected. Updates are revision-checked and audited; no acceptance records are removed.",
 *         "security": [
 *           {
 *             "bearerAuth": []
 *           }
 *         ],
 *         "responses": {
 *           "200": {
 *             "description": "Success",
 *             "content": {
 *               "application/json": {
 *                 "schema": {
 *                   "type": "object",
 *                   "required": [
 *                     "success",
 *                     "data"
 *                   ],
 *                   "properties": {
 *                     "success": {
 *                       "type": "boolean",
 *                       "example": true
 *                     },
 *                     "data": {
 *                       "$ref": "#/components/schemas/ConsentPolicy"
 *                     }
 *                   }
 *                 }
 *               }
 *             }
 *           },
 *           "400": {
 *             "description": "Invalid input."
 *           },
 *           "401": {
 *             "description": "Authentication required."
 *           },
 *           "403": {
 *             "description": "Active platform admin required; sellers, employees, and App users are denied."
 *           },
 *           "409": {
 *             "description": "Stale policy revision, duplicate version label, or historical-version reactivation."
 *           },
 *           "503": {
 *             "description": "Consent storage/integrity unavailable; current policy is preserved."
 *           }
 *         },
 *         "requestBody": {
 *           "required": true,
 *           "content": {
 *             "application/json": {
 *               "schema": {
 *                 "type": "object",
 *                 "additionalProperties": false,
 *                 "required": [
 *                   "enabled",
 *                   "expectedPolicyRevision"
 *                 ],
 *                 "properties": {
 *                   "enabled": {
 *                     "type": "boolean"
 *                   },
 *                   "expectedPolicyRevision": {
 *                     "type": "integer",
 *                     "minimum": 0
 *                   }
 *                 }
 *               }
 *             }
 *           }
 *         }
 *       }
 *     }
 *   }
 * }
 */
