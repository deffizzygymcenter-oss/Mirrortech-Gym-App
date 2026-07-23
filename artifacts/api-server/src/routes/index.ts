import { Router, type IRouter } from "express";
import healthRouter from "./health.js";
import membersRouter from "./members.js";
import attendanceRouter from "./attendance.js";
import hikvisionRouter from "./hikvision.js";
import notificationsRouter from "./notifications.js";
import marketingRouter from "./marketing.js";
import authRouter from "./auth.js";
import usersRouter from "./users.js";
import applicationsRouter from "./applications.js";
import packagesRouter from "./packages.js";
import expensesRouter from "./expenses.js";
import settingsRouter from "./settings.js";
import paystackRouter from "./paystack.js";

const router: IRouter = Router();

router.use(authRouter);
router.use(usersRouter);
router.use(healthRouter);
router.use(membersRouter);
router.use(attendanceRouter);
router.use(hikvisionRouter);
router.use(notificationsRouter);
router.use(marketingRouter);
router.use(applicationsRouter);
router.use(packagesRouter);
router.use(expensesRouter);
router.use(settingsRouter);
router.use(paystackRouter);

export default router;
