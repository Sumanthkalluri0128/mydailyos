import { confirmAction } from "../utils/confirm";
import { undoGate } from "../utils/undo";
import Buddy from "../motion/Buddy";
import { notify } from "../utils/notify";
import { apiFetch } from "../config/api";
import { useEffect, useState } from "react";
import { API_URL } from "../config";
import { useT } from "../i18n";

function FoodPage() {
  const { t } = useT();
  const [foods, setFoods] = useState([]);
const [showForm, setShowForm] = useState(false);
const [loading, setLoading] = useState(true);
const [search, setSearch] = useState("");
const [favoritesOnly, setFavoritesOnly] = useState(false);
const [editingFood, setEditingFood] = useState(null);
  const [form, setForm] = useState({
    name: "",
    brand: "",
    servingSize: "",
    servingUnit: "g",
    calories: "",
    protein: "",
    carbohydrates: "",
    fat: "",
    fiber: "",
    sugar: "",
    notes: "",
  });

  // Get foods from backend
  const fetchFoods = async (
  searchValue = search,
  favoriteValue = favoritesOnly
) => {
  try {
    const params = new URLSearchParams();

    if (searchValue.trim()) {
      params.append("search", searchValue.trim());
    }

    if (favoriteValue) {
      params.append("favorites", "true");
    }

    const url = `${API_URL}/api/foods?${params.toString()}`;

    const response = await apiFetch(url);

    const data = await response.json();

    if (data.success) {
      setFoods(data.foods);
    }
  } catch (error) {
    console.error("Failed to fetch foods:", error);
  } finally {
    setLoading(false);
  }
};

  useEffect(() => {
    fetchFoods();
  }, []);

  // Handle input changes
  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  // Save food
  const handleSubmit = async (event) => {
  event.preventDefault();

  try {
    const foodData = {
      ...form,
      servingSize: Number(form.servingSize),
      calories: Number(form.calories),
      protein: Number(form.protein || 0),
      carbohydrates: Number(form.carbohydrates || 0),
      fat: Number(form.fat || 0),
      fiber: Number(form.fiber || 0),
      sugar: Number(form.sugar || 0),
    };

    const isEditing = Boolean(editingFood);

    const url = isEditing
      ? `${API_URL}/api/foods/${editingFood._id}`
      : `${API_URL}/api/foods`;

    const response = await apiFetch(url, {
      method: isEditing ? "PUT" : "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(foodData),
    });

    const data = await response.json();

    if (!response.ok) {
      notify(data.message || "Failed to save food", "error");
      return;
    }

    // Refresh foods from database
    await fetchFoods(search, favoritesOnly);

    // Reset form
    setForm({
      name: "",
      brand: "",
      servingSize: "",
      servingUnit: "g",
      calories: "",
      protein: "",
      carbohydrates: "",
      fat: "",
      fiber: "",
      sugar: "",
      notes: "",
    });

    setEditingFood(null);
    setShowForm(false);
  } catch (error) {
    console.error("Failed to save food:", error);
    notify("Could not connect to the backend.", "error");
  }
};
 
  const handleEdit = (food) => {
  setEditingFood(food);

  setForm({
    name: food.name || "",
    brand: food.brand || "",
    servingSize: food.servingSize || "",
    servingUnit: food.servingUnit || "g",
    calories: food.calories ?? "",
    protein: food.protein ?? "",
    carbohydrates: food.carbohydrates ?? "",
    fat: food.fat ?? "",
    fiber: food.fiber ?? "",
    sugar: food.sugar ?? "",
    notes: food.notes || "",
  });

  setShowForm(true);
};

  return (
    <div className="food-page">
      <div className="food-header">
        <div>
          <h1>{t("ui.foodpage.my-foods")}</h1>
          <p>
            {t("ui.foodpage.your-personal-food-database-these")}
          </p>
        </div>

        <button
          className="primary-button"
          onClick={() => setShowForm(true)}
        >
          {t("ui.foodpage.add-food")}
        </button>
      </div>

      {showForm && (
        <div className="food-form-card">
          <div className="form-header">
            <div>
              <h2>{editingFood ? "Edit Food" : "Add Food"}</h2>

<p>
  {editingFood
    ? "Update your stored nutrition values."
    : "Enter your own nutrition values."}
</p>
            </div>

            <button
              className="close-button"
              aria-label={t("ui.foodpage.close")}
              onClick={() => setShowForm(false)}
            >
              ×
            </button>
          </div>

          <form onSubmit={handleSubmit}>
            <div className="form-grid">
              <div className="form-field full">
                <label>{t("ui.foodpage.food-name")}</label>
                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  placeholder={t("ui.foodpage.e-g-cooked-rice")}
                  required
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.brand")}</label>
                <input
                  name="brand"
                  value={form.brand}
                  onChange={handleChange}
                  placeholder={t("ui.foodpage.optional")}
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.serving-size")}</label>
                <div className="serving-input">
                  <input
                    type="number"
                    name="servingSize"
                    value={form.servingSize}
                    onChange={handleChange}
                    min="0"
                    step="any"
                    placeholder="100"
                    required
                  />

                  <select
                    name="servingUnit"
                    value={form.servingUnit}
                    onChange={handleChange}
                  >
                    <option value="g">g</option>
                    <option value="ml">{t("ui.foodpage.ml")}</option>
                    <option value="piece">{t("ui.foodpage.piece")}</option>
                    <option value="serving">{t("ui.foodpage.serving")}</option>
                  </select>
                </div>
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.calories")}</label>
                <input
                  type="number"
                  name="calories"
                  value={form.calories}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="130"
                  required
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.protein-g")}</label>
                <input
                  type="number"
                  name="protein"
                  value={form.protein}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="2.7"
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.carbohydrates-g")}</label>
                <input
                  type="number"
                  name="carbohydrates"
                  value={form.carbohydrates}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="28"
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.fat-g")}</label>
                <input
                  type="number"
                  name="fat"
                  value={form.fat}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="0.3"
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.fiber-g")}</label>
                <input
                  type="number"
                  name="fiber"
                  value={form.fiber}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="0.4"
                />
              </div>

              <div className="form-field">
                <label>{t("ui.foodpage.sugar-g")}</label>
                <input
                  type="number"
                  name="sugar"
                  value={form.sugar}
                  onChange={handleChange}
                  min="0"
                  step="any"
                  placeholder="0"
                />
              </div>

              <div className="form-field full">
                <label>{t("ui.foodpage.notes")}</label>
                <textarea
                  name="notes"
                  value={form.notes}
                  onChange={handleChange}
                  placeholder={t("ui.foodpage.optional-notes-about-this-food")}
                  rows="3"
                />
              </div>
            </div>

            <div className="form-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowForm(false)}
              >
                {t("ui.foodpage.cancel")}
              </button>

              <button
  type="submit"
  className="primary-button"
>
  {editingFood ? "Update Food" : "Save Food"}
</button>
            </div>
          </form>
        </div>
      )}

      <div className="food-list-card">
        <div className="section-header">
  <div>
    <h2>{t("ui.foodpage.saved-foods")}</h2>
    <p>{foods.length} food(s) shown</p>
  </div>
</div>

<div className="food-filters">
  <input
    type="text"
    data-tour="food-search"
    placeholder={t("ui.foodpage.search-foods")}
    value={search}
    onChange={(event) => {
      const value = event.target.value;

      setSearch(value);
      fetchFoods(value, favoritesOnly);
    }}
  />

  <button
    className={favoritesOnly ? "filter-active" : ""}
    onClick={() => {
      const newValue = !favoritesOnly;

      setFavoritesOnly(newValue);
      fetchFoods(search, newValue);
    }}
  >
    {t("ui.foodpage.favorites")}
  </button>
</div>

        {loading ? (
          <p>{t("ui.foodpage.loading-foods")}</p>
        ) : foods.length === 0 ? (
          <div className="empty-state">
            <Buddy scene="eat" size={96} />
            <h3>{t("ui.foodpage.no-foods-yet")}</h3>
            <p>
              {t("ui.foodpage.add-your-first-food-to")}
            </p>

            <button
              className="primary-button"
              onClick={() => setShowForm(true)}
            >
              {t("ui.foodpage.add-your-first-food")}
            </button>
          </div>
        ) : (
          <div className="food-table">
            <div className="food-table-header">
  <span>{t("ui.foodpage.food")}</span>
  <span>{t("ui.foodpage.serving-2")}</span>
  <span>{t("ui.foodpage.calories-2")}</span>
  <span>{t("ui.foodpage.protein")}</span>
  <span>{t("ui.foodpage.carbs")}</span>
  <span>{t("ui.foodpage.fat")}</span>
  <span>{t("ui.foodpage.favorite")}</span>
  <span>{t("ui.foodpage.edit")}</span>
  <span>{t("ui.foodpage.delete")}</span>
</div>
            {foods.map((food) => (
  <div className="food-row" key={food._id}>
    <div>
      <strong>{food.name}</strong>

      {food.brand && (
        <small>{food.brand}</small>
      )}
    </div>

    <span>
      {food.servingSize} {food.servingUnit}
    </span>

    <strong>{food.calories} kcal</strong>

    <span>{food.protein} g</span>

    <span>{food.carbohydrates} g</span>

    <span>{food.fat} g</span>

    <button
      className="favorite-button"
      onClick={async () => {
        try {
          const response = await apiFetch(
            `${API_URL}/api/foods/${food._id}/favorite`,
            {
              method: "PATCH",
            }
          );

          if (!response.ok) {
            throw new Error("Failed to update favorite");
          }

          await fetchFoods(search, favoritesOnly);
        } catch (error) {
          console.error("Failed to update favorite:", error);
        }
      }}
      title={t("ui.foodpage.favorite")}
      aria-label={food.isFavorite ? "Remove from favorites" : "Add to favorites"}
    >
      {food.isFavorite ? "⭐" : "☆"}
    </button>

    <button
      className="food-action-button"
      onClick={() => handleEdit(food)}
      title={t("ui.foodpage.edit-food")}
      aria-label={t("ui.foodpage.edit-food")}
    >
      ✏️
    </button>

    <button
      className="food-action-button delete-button"
      aria-label={t("ui.foodpage.delete-food")}
      onClick={async () => {
        const go = await undoGate({ what: food.name, hide: () => setFoods((cur) => cur.filter((x) => x._id !== food._id)), restore: () => fetchFoods() });
    if (!go) return;

        try {
          const response = await apiFetch(
            `${API_URL}/api/foods/${food._id}`,
            {
              method: "DELETE",
            }
          );

          const data = await response.json();

          if (!response.ok) {
            notify(data.message || "Failed to delete food", "error");
            return;
          }

          await fetchFoods(search, favoritesOnly);
        } catch (error) {
          console.error("Failed to delete food:", error);
          notify("Could not connect to the backend.", "error");
        }
      }}
      title={t("ui.foodpage.delete-food")}
    >
      🗑️
    </button>
  </div>
))}
          </div>
        )}
      </div>
    </div>
  );
}

export default FoodPage;