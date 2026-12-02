import { Router } from "express";
import controller from "../controller/userConsent";
import isAuth from "../middleware/isAuth";
import { acceptConsentBody, requireAppUser } from "../middleware/userConsent";
import validateZod from "../middleware/validateZod";

const router = Router();
router.get("/current", controller.current);
router.get("/status", isAuth, requireAppUser, controller.status);
router.post("/accept", isAuth, requireAppUser, validateZod({ body: acceptConsentBody }), controller.accept);
export default router;
