require('dotenv').config();
const express = require('express');
const cors = require('cors');
const bodyParser = require('body-parser');
const mongoose = require('mongoose');
const nodemailer = require('nodemailer');

const app = express();
const PORT = process.env.PORT || process.env.PORT_NEW || 4000;

// Middleware
app.use(cors());
app.use(bodyParser.json());
app.use(express.static(__dirname)); // Serve static files from new-website folder

// --- MONGODB CONNECTION (NEW CLUSTER) ---
mongoose.connect(process.env.MONGO_URI_NEW)
    .then(() => console.log('✅ Connected to NEW MongoDB Atlas Cluster'))
    .catch(err => console.error('❌ MongoDB Connection Error (NEW):', err));

// --- EMAIL CONFIGURATION ---
// Temporarily disabled - uncomment when email is configured
/*
const transporter = nodemailer.createTransporter({
    service: 'gmail',
    auth: {
        user: process.env.EMAIL_USER_NEW,
        pass: process.env.EMAIL_PASS_NEW
    }
});
*/

// Email function for security alerts (temporarily disabled)
async function sendSecurityAlert(email, username, attempts, isLocked = false) {
    console.log(`📧 Email alert would be sent to ${email} (${attempts} attempts, locked: ${isLocked})`);
    // Email functionality temporarily disabled
    return Promise.resolve();
}

// --- SCHEMAS ---

// 1. User Schema
const UserSchema = new mongoose.Schema({
    username: { type: String, required: true, unique: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    loginAttempts: { type: Number, default: 0 },
    lastFailedLogin: Date,
    accountLocked: { type: Boolean, default: false },
    lockUntil: Date
});

// 2. Personal Expenses
const PersonalExpenseSchema = new mongoose.Schema({
    userEmail: { type: String, required: true },
    type: { type: String, enum: ['expense', 'income'], required: true },
    amount: { type: Number, required: true },
    category: String,
    categoryName: String,
    note: String,
    date: Date
});

// 3. Groups
const GroupSchema = new mongoose.Schema({
    id: { type: String, required: true, unique: true },
    name: { type: String, required: true },
    lastMsg: String,
    time: String,
    color: String,
    createdBy: String,
    members: [{ 
        email: String, 
        name: String, 
        addedAt: { type: Date, default: Date.now }
    }],
    createdAt: { type: Date, default: Date.now }
});

// 4. Group Expenses
const GroupExpenseSchema = new mongoose.Schema({
    groupId: { type: String, required: true },
    amount: { type: Number, required: true },
    category: String,
    description: String,
    paidBy: String,
    date: Date
});

// 5. Roommate Transactions
const RoommateTxSchema = new mongoose.Schema({
    userEmail: String,
    amount: { type: Number, required: true },
    category: String,
    paidBy: String,
    splitAmong: [String],
    date: Date
});

// 6. User Budget
const BudgetSchema = new mongoose.Schema({
    userEmail: { type: String, required: true, unique: true },
    monthlyBudget: { type: Number, default: 0 },
    updatedAt: { type: Date, default: Date.now }
});

// 7. Savings Goals
const SavingsGoalSchema = new mongoose.Schema({
    userEmail: { type: String, required: true },
    name: { type: String, required: true },
    targetAmount: { type: Number, required: true },
    savedAmount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now }
});

// 8. Debt/Settlement Records
const DebtSchema = new mongoose.Schema({
    groupId: String,
    fromUser: String,
    toUser: String,
    amount: Number,
    settled: { type: Boolean, default: false },
    settledAt: Date,
    createdAt: { type: Date, default: Date.now }
});

// --- MODELS ---
const User = mongoose.model('User', UserSchema);
const PersonalExpense = mongoose.model('PersonalExpense', PersonalExpenseSchema);
const Group = mongoose.model('Group', GroupSchema);
const GroupExpense = mongoose.model('GroupExpense', GroupExpenseSchema);
const RoommateTx = mongoose.model('RoommateTx', RoommateTxSchema);
const Budget = mongoose.model('Budget', BudgetSchema);
const SavingsGoal = mongoose.model('SavingsGoal', SavingsGoalSchema);
const Debt = mongoose.model('Debt', DebtSchema);

// --- ROUTES ---

// >>> AUTH <<<
app.post('/api/register', async (req, res) => {
    try {
        const { username, email, password } = req.body;
        
        // Email validation
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ error: 'Please enter a valid email address' });
        }
        
        const existing = await User.findOne({ $or: [{ username }, { email }] });
        if (existing) return res.status(400).json({ error: 'User exists' });
        await new User({ username, email, password }).save();
        res.json({ message: 'Registered' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        const user = await User.findOne({ username });
        
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Check if account is locked
        if (user.accountLocked && user.lockUntil && new Date() < user.lockUntil) {
            const remainingTime = Math.ceil((user.lockUntil - new Date()) / (1000 * 60));
            return res.status(423).json({ 
                error: 'Account locked', 
                message: `Account is locked for ${remainingTime} more minutes due to multiple failed login attempts.`,
                lockUntil: user.lockUntil,
                attempts: user.loginAttempts
            });
        }

        // If lock time has expired, unlock the account
        if (user.accountLocked && user.lockUntil && new Date() >= user.lockUntil) {
            await User.updateOne({ username }, {
                accountLocked: false,
                lockUntil: null,
                loginAttempts: 0
            });
        }
        
        if (user.password === password) {
            // Successful login - reset all security measures
            await User.updateOne({ username }, { 
                loginAttempts: 0, 
                lastFailedLogin: null,
                accountLocked: false,
                lockUntil: null
            });
            res.json({ message: 'Success', user: { username: user.username, email: user.email } });
        } else {
            // Failed login
            const newAttempts = (user.loginAttempts || 0) + 1;
            const lockAccount = newAttempts >= 5;
            const lockUntil = lockAccount ? new Date(Date.now() + 30 * 60 * 1000) : null;
            
            await User.updateOne({ username }, { 
                loginAttempts: newAttempts, 
                lastFailedLogin: new Date(),
                accountLocked: lockAccount,
                lockUntil: lockUntil
            });
            
            // Send email alert after 3 failed attempts, and when locked
            if (newAttempts >= 3) {
                await sendSecurityAlert(user.email, username, newAttempts, lockAccount);
            }
            
            if (lockAccount) {
                res.status(423).json({ 
                    error: 'Account locked', 
                    message: 'Account locked for 30 minutes due to 5 failed login attempts. Security alert sent to your email.',
                    attempts: newAttempts,
                    lockUntil: lockUntil
                });
            } else {
                res.status(401).json({ 
                    error: 'Invalid credentials', 
                    attempts: newAttempts,
                    remaining: 5 - newAttempts
                });
            }
        }
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> PERSONAL EXPENSES <<<
app.get('/api/personal/:email', async (req, res) => {
    try {
        const expenses = await PersonalExpense.find({ userEmail: req.params.email });
        res.json(expenses);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/personal/add', async (req, res) => {
    try {
        await new PersonalExpense(req.body).save();
        res.json({ message: 'Saved' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> GROUPS <<<
app.get('/api/groups', async (req, res) => {
    try {
        const userEmail = req.query.email;
        let groups;
        
        if (userEmail) {
            // Filter groups where user is a member (by email or name)
            groups = await Group.find({
                $or: [
                    { 'members.email': userEmail },
                    { 'members.email': { $regex: new RegExp('^' + userEmail + '$', 'i') } },
                    { createdBy: userEmail }
                ]
            }).sort({ _id: -1 });
        } else {
            // If no email provided, return all groups (backward compatibility)
            groups = await Group.find().sort({ _id: -1 });
        }
        
        res.json(groups);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.get('/api/groups/:id', async (req, res) => {
    try {
        const group = await Group.findOne({ id: req.params.id });
        if (!group) return res.status(404).json({ error: 'Group not found' });
        res.json(group);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/groups/create', async (req, res) => {
    try {
        await new Group(req.body).save();
        res.json({ message: 'Group Created' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/groups/:id/members/add', async (req, res) => {
    try {
        const { email, name } = req.body;
        await Group.updateOne(
            { id: req.params.id },
            { $push: { members: { email, name, addedAt: new Date() } } }
        );
        res.json({ message: 'Member added' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/groups/:id/members/remove', async (req, res) => {
    try {
        const { email } = req.body;
        await Group.updateOne(
            { id: req.params.id },
            { $pull: { members: { email } } }
        );
        res.json({ message: 'Member removed' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> GROUP EXPENSES <<<
app.get('/api/groups/:id/expenses', async (req, res) => {
    try {
        const expenses = await GroupExpense.find({ groupId: req.params.id }).sort({ date: -1 });
        res.json(expenses);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/groups/expense/add', async (req, res) => {
    try {
        await new GroupExpense(req.body).save();
        // Update Group Last Msg
        await Group.updateOne(
            { id: req.body.groupId },
            { lastMsg: `${req.body.paidBy} added ₹${req.body.amount}`, time: 'Just now' }
        );
        res.json({ message: 'Expense Added' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> ROOMMATE <<<
app.get('/api/roommate', async (req, res) => {
    try {
        const txs = await RoommateTx.find().sort({ date: -1 });
        res.json(txs);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/roommate/add', async (req, res) => {
    try {
        await new RoommateTx(req.body).save();
        res.json({ message: 'Saved' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// Health check
app.get('/api/health', (req, res) => {
    res.json({ 
        status: 'OK', 
        server: 'new',
        timestamp: new Date().toISOString(),
        port: PORT
    });
});

// >>> BUDGET APIs <<<
app.get('/api/budget/:email', async (req, res) => {
    try {
        const budget = await Budget.findOne({ userEmail: req.params.email });
        res.json(budget || { monthlyBudget: 0 });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/budget/set', async (req, res) => {
    try {
        const { userEmail, monthlyBudget } = req.body;
        await Budget.findOneAndUpdate(
            { userEmail },
            { monthlyBudget, updatedAt: new Date() },
            { upsert: true, new: true }
        );
        res.json({ message: 'Budget saved' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> SAVINGS GOALS APIs <<<
app.get('/api/goals/:email', async (req, res) => {
    try {
        const goals = await SavingsGoal.find({ userEmail: req.params.email });
        res.json(goals);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/goals/add', async (req, res) => {
    try {
        await new SavingsGoal(req.body).save();
        res.json({ message: 'Goal added' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/goals/update', async (req, res) => {
    try {
        const { goalId, savedAmount } = req.body;
        await SavingsGoal.findByIdAndUpdate(goalId, { savedAmount });
        res.json({ message: 'Goal updated' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.delete('/api/goals/:id', async (req, res) => {
    try {
        await SavingsGoal.findByIdAndDelete(req.params.id);
        res.json({ message: 'Goal deleted' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> DEBT/REMINDER APIs <<<
app.get('/api/debts/:email', async (req, res) => {
    try {
        // Get all debts where user owes money or is owed money
        const debts = await Debt.find({
            $or: [
                { fromUser: req.params.email },
                { toUser: req.params.email }
            ],
            settled: false
        });
        res.json(debts);
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/debts/create', async (req, res) => {
    try {
        await new Debt(req.body).save();
        res.json({ message: 'Debt recorded' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

app.post('/api/debts/settle', async (req, res) => {
    try {
        const { debtId } = req.body;
        await Debt.findByIdAndUpdate(debtId, { settled: true, settledAt: new Date() });
        res.json({ message: 'Debt settled' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> EMAIL REMINDER API <<<
app.post('/api/send-reminder', async (req, res) => {
    try {
        const { toEmail, fromName, amount, groupName } = req.body;
        
        // For now, just log the reminder (email sending disabled)
        console.log(`📧 REMINDER: ${fromName} is reminding ${toEmail} about ₹${amount} for ${groupName}`);
        
        // When email is configured, uncomment this:
        /*
        const mailOptions = {
            from: process.env.EMAIL_USER_NEW,
            to: toEmail,
            subject: `💸 Payment Reminder from ${fromName}`,
            html: `
                <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
                    <h2 style="color: #00f0ff;">Payment Reminder</h2>
                    <p>Hi there!</p>
                    <p><strong>${fromName}</strong> is reminding you about a pending payment:</p>
                    <div style="background: #f5f5f5; padding: 15px; border-radius: 8px; margin: 15px 0;">
                        <p style="margin: 0;"><strong>Amount:</strong> ₹${amount}</p>
                        <p style="margin: 10px 0 0 0;"><strong>Group:</strong> ${groupName}</p>
                    </div>
                    <p>Please settle this amount at your earliest convenience.</p>
                    <p style="color: #666; font-size: 12px; margin-top: 20px;">
                        This is an automated reminder from Expense Manager.
                    </p>
                </div>
            `
        };
        await transporter.sendMail(mailOptions);
        */
        
        res.json({ message: 'Reminder sent (logged)' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// >>> WEEKLY SUMMARY API <<<
app.post('/api/send-weekly-summary', async (req, res) => {
    try {
        const { userEmail } = req.body;
        
        // Get this week's expenses
        const oneWeekAgo = new Date();
        oneWeekAgo.setDate(oneWeekAgo.getDate() - 7);
        
        const expenses = await PersonalExpense.find({
            userEmail,
            date: { $gte: oneWeekAgo },
            type: 'expense'
        });
        
        const totalSpent = expenses.reduce((sum, e) => sum + e.amount, 0);
        const categoryTotals = {};
        expenses.forEach(e => {
            categoryTotals[e.categoryName || e.category] = (categoryTotals[e.categoryName || e.category] || 0) + e.amount;
        });
        
        console.log(`📊 WEEKLY SUMMARY for ${userEmail}:`);
        console.log(`   Total Spent: ₹${totalSpent}`);
        console.log(`   Categories:`, categoryTotals);
        
        res.json({ 
            message: 'Weekly summary generated',
            totalSpent,
            categoryTotals,
            transactionCount: expenses.length
        });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// Start
app.listen(PORT, () => {
    console.log(`🆕 NEW Server running at http://localhost:${PORT}`);
});