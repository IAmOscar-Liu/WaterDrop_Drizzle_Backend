import SellerEarningsRouter from "./admin-seller-earnings";
import { Router } from "express";
import AccountRouter from "./admin-account";
import AccountWalletRouter from "./admin-account-wallet";
import AdvertisementRouter from "./admin-advertisement";
import ChatroomRouter from "./admin-chatroom";
import DeliveryRouter from "./admin-delivery";
import FileRouter from "./admin-file";
import OrderRouter from "./admin-order";
import ProductRouter from "./admin-product";
import RefundRouter from "./admin-refund";
import SystemRouter from "./admin-system";
import DashboardRouter from "./admin-dashboard";
import SidebarNotificationRouter from "./admin-sidebar-notification";

import UserConsentRouter from "./admin-user-consent";

const router = Router();
router.use("/user-consent", UserConsentRouter);

router.use("/seller-earnings", SellerEarningsRouter);
router.use("/account", AccountRouter);
router.use("/account-wallet", AccountWalletRouter);
router.use("/dashboard", DashboardRouter);
router.use("/sidebar-notifications", SidebarNotificationRouter);
router.use("/product", ProductRouter);
router.use("/advertisement", AdvertisementRouter);
router.use("/order", OrderRouter);
router.use("/delivery", DeliveryRouter);
router.use("/refund", RefundRouter);
router.use("/chatroom", ChatroomRouter);
router.use("/file", FileRouter);
router.use("/system", SystemRouter);

export default router;
