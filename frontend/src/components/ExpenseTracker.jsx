import { useEffect, useState, useRef } from "react";
import { Plus, Pencil, Trash2, AlertTriangle, X } from "lucide-react";
import {
  listExpenses,
  getExpenseComparison,
  createExpense,
  updateExpense,
  deleteExpense,
} from "../api/api";
import { CATEGORY_META } from "../lib/budgetCategories";
import { todayIso } from "../lib/formatDate";
import { shortDate } from "../lib/tripMoney";
import "../styles/ExpenseTracker.css";

export default function ExpenseTracker({ trip, budget, canEdit = false }) {
  const tripId = trip.tripId;

  const [expenses, setExpenses] = useState([]);
  const [comparison, setComparison] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const dialogRef = useRef(null);
  const [editingId, setEditingId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState("");

    const [form, setForm] = useState({
        category: "Food",
        amount: "",
        expenseDate: todayIso(),
        description: "",
    });

    const currency = comparison?.currency || trip.currency || "USD";
    const wholeCurrency = ["JPY", "KRW"].includes(currency);

    const money = (amount) =>
    new Intl.NumberFormat("en-US", {
        style: "currency",
        currency,
    }).format(Number(amount));

    const categories = [
    ...new Set([
        ...Object.keys(CATEGORY_META),
        ...Object.keys(budget?.allocations || {}),
        "Other",
    ]),
    ];

  useEffect(() => {
    let cancelled = false;

    setLoading(true);
    setError("");

    Promise.all([
      listExpenses(tripId),
      getExpenseComparison(tripId),
    ])
      .then(([expenseData, comparisonData]) => {
        if (!cancelled) {
          setExpenses(expenseData);
          setComparison(comparisonData);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err.message || "Could not load expenses.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [tripId]);


  useEffect(() => {
    if (showForm && dialogRef.current && !dialogRef.current.open) {
        dialogRef.current.showModal();
    }
    }, [showForm]);

  function openAddForm() {
    if (!canEdit) return;
        setEditingId(null);
        setForm({
            category: "Food",
            amount: "",
            expenseDate: todayIso(),
            description: "",
        });
        setFormError("");
        setShowForm(true);
}

function openEditForm(expense) {
    if (!canEdit) return;
        setEditingId(expense.id);
        setForm({
            category: expense.category,
            amount: String(expense.amount),
            expenseDate: expense.expenseDate,
            description: expense.description || "",
        });
        setFormError("");
        setShowForm(true);
        }

function closeForm() {
  setShowForm(false);
  setEditingId(null);
  setFormError("");
}

async function refreshExpenses() {
  const [expenseData, comparisonData] = await Promise.all([
    listExpenses(tripId),
    getExpenseComparison(tripId),
  ]);

  setExpenses(expenseData);
  setComparison(comparisonData);
}

    async function handleSave(e) {
    e.preventDefault();
    if (!canEdit) return;
        setFormError("");

        const amount = Number(form.amount);

        if (!form.category.trim() || form.category.length > 50) {
            setFormError("Please enter a valid category.");
            return;
        }

        if (!Number.isFinite(amount) || amount <= 0 || amount >= 10000000000) {
            setFormError("Please enter a valid positive amount.");
            return;
        }

        if (wholeCurrency && !Number.isInteger(amount)) {
            setFormError(`${currency} requires a whole-number amount.`);
            return;
        }

        if (!/^\d+(\.\d{1,2})?$/.test(form.amount)) {
            setFormError("Please enter an amount with up to two decimal places.");
            return;
        }

        if (!form.expenseDate) {
            setFormError("Please select an expense date.");
            return;
        }

        if (form.description.length > 255) {
            setFormError("Description cannot exceed 255 characters.");
            return;
        }

        const payload = {
            category: form.category.trim(),
            amount,
            expenseDate: form.expenseDate,
            description: form.description.trim(),
        };

        setSaving(true);

        try {
            if (editingId !== null) {
            await updateExpense(tripId, editingId, payload);
            } else {
            await createExpense(tripId, payload);
            }

            closeForm();

            try {
            await refreshExpenses();
            setError("");
                } catch {
                setError("Expense saved, but the list could not refresh. Please reload the page.");
                }
            } catch (err) {
                setFormError(err.message || "Could not save the expense.");
            } finally {
                setSaving(false);
            }
            }

    async function handleDelete(expense) {
        if (!canEdit) return;
            const confirmed = window.confirm(
                `Delete "${expense.description || expense.category}" (${money(expense.amount)})? This cannot be undone.`
            );

            if (!confirmed) return;

            setSaving(true);
            setError("");

            try {
                await deleteExpense(tripId, expense.id);

                try {
                await refreshExpenses();
                } catch {
                setError(
                    "Expense deleted, but the list could not refresh. Please reload the page."
                );
                }
            } catch (err) {
                setError(err.message || "Could not delete the expense.");
            } finally {
                setSaving(false);
            }
        }


  return (
    <section className="et-section">
      <div className="et-header">
        <div>
            <h2 className="tb-wide">Actual expenses</h2>
            <p className="bp-muted">
            Track what you've spent on this trip.
            </p>
        </div>

            {canEdit && (
                <button
                    type="button"
                    className="tb-btn tb-btn-accent"
                    onClick={openAddForm}
                    disabled={loading || saving || showForm || !!error}
                >
                    <Plus size={18} />
                    Add expense
                </button>
            )}
        </div>
    {!loading && !error && comparison && (
        <div className="et-overview">
            <h3 className="tb-wide">Spending overview</h3>

            <div className="et-summary-grid">
            <div className="et-summary-card">
                <span>Planned budget</span>
                <strong className="tb-num">
                {comparison.comparable
                    ? money(comparison.plannedBudget)
                    : "Not available"}
                </strong>
            </div>

            <div className="et-summary-card">
                <span>Actual spending</span>
                <strong className="tb-num">
                {money(comparison.totalSpent)}
                </strong>
            </div>

            <div className="et-summary-card">
                <span>
                {comparison.status === "OVER_BUDGET"
                    ? "Over budget"
                    : "Remaining budget"}
                </span>

                <strong
                className={`tb-num ${
                    comparison.status === "OVER_BUDGET"
                    ? "et-over-budget"
                    : "et-remaining"
                }`}
                >
                {comparison.comparable
                    ? money(
                        comparison.status === "OVER_BUDGET"
                        ? comparison.overBudgetAmount
                        : comparison.remainingBudget
                    )
                    : "Not available"}
                </strong>
            </div>
            </div>

            {comparison.comparable &&
            comparison.percentSpent != null && (
                <div className="et-progress">
                <div className="et-progress-track">
                    <div
                    className={`et-progress-fill ${
                        comparison.status === "OVER_BUDGET"
                        ? "is-over"
                        : ""
                    }`}
                    style={{
                        width: `${Math.min(
                        100,
                        Math.max(0, Number(comparison.percentSpent))
                        )}%`,
                    }}
                    />
                </div>

                <p className="bp-muted">
                    {Number(comparison.percentSpent).toFixed(1)}%
                    of your planned budget spent
                </p>
                </div>
            )}

            {comparison.status === "OVER_BUDGET" && (
            <p className="et-warning" role="alert">
                <AlertTriangle size={18} />
                You have exceeded your total budget by{" "}
                {money(comparison.overBudgetAmount)}.
            </p>
            )}

            {!comparison.comparable && (
            <p className="bp-muted">
                {comparison.message ||
                "Budget comparison is not available for this trip."}
            </p>
            )}

            {comparison.conversion && (
            <p className="bp-muted">
                Budget converted from {comparison.conversion.from} to{" "}
                {comparison.conversion.to} for spending comparison.
                {comparison.conversion.notice &&
                ` ${comparison.conversion.notice}`}
            </p>
            )}
        </div>
        )}


    {!loading && !error && comparison &&
        comparison.categories?.length > 0 && (
            <div className="et-category-comparison">
            <h3 className="tb-wide">
                Planned vs. actual spending
            </h3>

            <div className="et-category-list">
                {comparison.categories.map((category) => {
                const isOver = category.status === "OVER_BUDGET";
                const isUnbudgeted = category.status === "UNBUDGETED";

                return (
                    <div
                    key={category.category}
                    className="et-category-row"
                    data-category={category.category}
                    >
                    <div className="et-category-heading">
                        <strong>{category.category}</strong>

                        <span className="tb-num">
                        {money(category.spent)}
                        {category.allocated != null &&
                            ` / ${money(category.allocated)}`}
                        </span>
                    </div>

                    {category.allocated != null && (
                        <div className="et-progress-track">
                        <div
                            className={`et-progress-fill ${
                            isOver ? "is-over" : ""
                            }`}
                            style={{
                            width: `${
                                isOver
                                ? 100
                                : Math.min(
                                    100,
                                    Math.max(
                                        0,
                                        Number(category.percentSpent) || 0
                                    )
                                    )
                            }%`,
                            }}
                        />
                        </div>
                    )}

                    {isOver ? (
                        <p className="et-warning">
                        <AlertTriangle size={16} />
                        {money(category.overBudgetAmount)} over budget
                        </p>
                    ) : isUnbudgeted ? (
                        <p className="et-warning">
                        <AlertTriangle size={16} />
                        No budget allocated for this category.
                        </p>
                    ) : category.remaining != null ? (
                        <p className="bp-muted">
                        {money(category.remaining)} remaining
                        </p>
                    ) : (
                        <p className="bp-muted">
                        Budget comparison unavailable.
                        </p>
                    )}
                    </div>
                );
                })}
            </div>
            </div>
    )}

    {canEdit && showForm && (
    <dialog
        ref={dialogRef}
        className="et-dialog"
        aria-labelledby="et-dialog-title"
        onCancel={(e) => {
        e.preventDefault();
        if (!saving) closeForm();
        }}
        onClick={(e) => {
        if (e.target === e.currentTarget && !saving) {
            closeForm();
        }
        }}
    >
        <form className="et-form" onSubmit={handleSave}>
        <div className="et-modal-header">
            <h3 id="et-dialog-title" className="tb-wide">
            {editingId !== null ? "Edit expense" : "Add expense"}
            </h3>

            <button
            type="button"
            className="tb-btn tb-btn-ghost et-close"
            onClick={closeForm}
            disabled={saving}
            aria-label="Close expense form"
            >
            <X size={20} />
            </button>
        </div>

        <p className="bp-muted">
            Record your spending for this trip.
        </p>

            <div className="et-form-grid">
            <label className="tb-field">
                Category
                <input
                className="tb-input"
                list="expense-categories"
                value={form.category}
                maxLength={50}
                onChange={(e) =>
                    setForm({ ...form, category: e.target.value })
                }
                required
                />
                <datalist id="expense-categories">
                {categories.map((category) => (
                    <option key={category} value={category} />
                ))}
                </datalist>
            </label>

            <label className="tb-field">
                Amount ({currency})
                <input
                className="tb-input"
                type="number"
                min={wholeCurrency ? "1" : "0.01"}
                max="9999999999.99"
                step={wholeCurrency ? "1" : "0.01"}
                placeholder={wholeCurrency ? "0" : "0.00"}
                value={form.amount}
                onChange={(e) =>
                    setForm({ ...form, amount: e.target.value })
                }
                required
                />
            </label>

            <label className="tb-field">
                Expense date
                <input
                className="tb-input"
                type="date"
                value={form.expenseDate}
                onChange={(e) =>
                    setForm({ ...form, expenseDate: e.target.value })
                }
                required
                />
            </label>

            <label className="tb-field">
                Description (optional)
                <input
                className="tb-input"
                placeholder="What did you spend money on?"
                maxLength={255}
                value={form.description}
                onChange={(e) =>
                    setForm({ ...form, description: e.target.value })
                }
                />
            </label>
            </div>

            {formError && (
            <p role="alert" className="error-text">
                {formError}
            </p>
            )}

            <div className="et-form-actions">
                    <button
                        type="button"
                        className="tb-btn tb-btn-outline"
                        onClick={closeForm}
                        disabled={saving}
                    >
                        Cancel
                    </button>

                    <button
                        type="submit"
                        className="tb-btn tb-btn-primary"
                        disabled={saving}
                    >
                        {saving ? "Saving..." : "Save expense"}
                    </button>
                </div>
                    </form>
        </dialog>
    )}

    {loading && <p>Loading expenses...</p>}

        {error && (
            <p role="alert" className="error-text">
            {error}
            </p>
        )}

        {!loading && !error && (
            <div className="et-history">
                <div className="et-history-header">
                <h3 className="tb-wide">Expense history</h3>
                <p className="bp-muted">
                    {expenses.length} recorded {expenses.length === 1 ? "expense" : "expenses"}
                </p>
                </div>

                {expenses.length === 0 ? (
                <div className="et-empty">
                    <p>No expenses recorded yet.</p>
                    <p className="bp-muted">
                        {canEdit
                            ? "Add your first expense to start tracking your spending."
                            : "No spending has been recorded for this trip yet."}
                    </p>
                </div>
                ) : (
                <div className="et-table-wrap">
                    <table className="et-table">
                    <thead>
                        <tr>
                        <th>Expense</th>
                        <th>Category</th>
                        <th>Date</th>
                        <th>Amount</th>
                        {canEdit && <th>Actions</th>}
                        </tr>
                    </thead>

                    <tbody>
                        {expenses.map((expense) => (
                        <tr key={expense.id}>
                            <td>
                            {expense.description || expense.category}
                            </td>

                            <td>
                            <span
                                className="et-category"
                                data-category={expense.category}
                            >
                                {expense.category}
                            </span>
                            </td>

                            <td>{shortDate(expense.expenseDate, true)}</td>

                            <td className="tb-num">v
                            {money(expense.amount)}
                            </td>

                            {canEdit && (
                                <td>
                                    <button
                                        type="button"
                                        className="tb-btn tb-btn-ghost"
                                        onClick={() => openEditForm(expense)}
                                        disabled={saving || showForm}
                                        aria-label="Edit expense"
                                        title="Edit expense"
                                    >
                                        <Pencil size={16} />
                                    </button>

                                    <button
                                        type="button"
                                        className="tb-btn tb-btn-ghost et-delete"
                                        onClick={() => handleDelete(expense)}
                                        disabled={saving || showForm}
                                        aria-label="Delete expense"
                                        title="Delete expense"
                                    >
                                        <Trash2 size={16} />
                                    </button>
                                </td>
                                )}
                        </tr>
                        ))}
                    </tbody>
                    </table>
                </div>
                )}
            </div>
    )}
        </section>
  );
}