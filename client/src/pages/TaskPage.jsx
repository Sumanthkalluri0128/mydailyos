import { confirmAction } from "../utils/confirm";
import { undoGate } from "../utils/undo";
import Buddy, { BuddyEmpty } from "../motion/Buddy";
import { AnimatedCheck } from "../motion/ActionKit";
import { notify } from "../utils/notify";
import { apiFetch } from "../config/api";
import { useEffect, useState } from "react";
import { getLocalDate } from "../utils/date";
import { API_URL } from "../config";
import { useT } from "../i18n";

function TaskPage({ onBack }) {
  const { t } = useT();
  const today = getLocalDate();

  const [tasks, setTasks] = useState([]);

  const [form, setForm] = useState({
    title: "",
    description: "",
    date: today,
    time: "",
    priority: "medium",
    category: "General",
    recurrence: "none",
    notes: "",
  });

  const [loading, setLoading] = useState(false);

  const fetchTasks = async () => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/tasks?date=${form.date}`
      );

      const data = await response.json();

      if (data.success) {
        setTasks(data.tasks);
      }
    } catch (error) {
      console.error("Failed to fetch tasks:", error);
    }
  };

  useEffect(() => {
    fetchTasks();
  }, [form.date]);

  const handleChange = (event) => {
    const { name, value } = event.target;

    setForm((previous) => ({
      ...previous,
      [name]: value,
    }));
  };

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!form.title.trim()) {
      notify("Please enter a task title.", "error");
      return;
    }

    try {
      setLoading(true);

      const response = await apiFetch(
        `${API_URL}/api/tasks`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify(form),
        }
      );

      const data = await response.json();

      if (data.success) {
        setForm({
          title: "",
          description: "",
          date: form.date,
          time: "",
          priority: "medium",
          category: "General",
          recurrence: "none",
          notes: "",
        });

        fetchTasks();
      } else {
        notify(data.message || "Failed to create task.", "error");
      }
    } catch (error) {
      console.error("Failed to create task:", error);
      notify("Failed to create task.", "error");
    } finally {
      setLoading(false);
    }
  };

  const toggleTask = async (id) => {
    try {
      const response = await apiFetch(
        `${API_URL}/api/tasks/${id}/toggle`,
        {
          method: "PATCH",
        }
      );

      const data = await response.json();

      if (data.success) {
        fetchTasks();
      }
    } catch (error) {
      console.error("Failed to toggle task:", error);
    }
  };

  const deleteTask = async (id) => {
    const go = await undoGate({ what: "Task", hide: () => setTasks((cur) => cur.filter((x) => x._id !== id)), restore: () => fetchTasks() });
    if (!go) return;

    try {
      const response = await apiFetch(
        `${API_URL}/api/tasks/${id}`,
        {
          method: "DELETE",
        }
      );

      const data = await response.json();

      if (data.success) {
        fetchTasks();
      }
    } catch (error) {
      console.error("Failed to delete task:", error);
    }
  };

  const completedTasks = tasks.filter(
    (task) => task.completed
  ).length;

  return (
    <div className="page">
      <button
        className="back-button"
        onClick={onBack}
      >
        {t("ui.taskpage.back-to-dashboard")}
      </button>

      <div className="bd-head"><h1>{t("ui.taskpage.tasks")}</h1><Buddy scene="task" size={76} says="Check 'em off!" /></div>

      <p>
        {completedTasks} of {tasks.length} tasks completed
      </p>

      <div className="task-layout">

        {/* ADD TASK */}
        <div className="card">
          <h2>{t("ui.taskpage.add-task")}</h2>

          <form onSubmit={handleSubmit}>

            <label>{t("ui.taskpage.task-title")}</label>
            <input
              type="text"
              name="title"
              placeholder={t("ui.taskpage.example-workout")}
              value={form.title}
              onChange={handleChange}
            />

            <label>{t("ui.taskpage.description")}</label>
            <textarea
              name="description"
              placeholder={t("ui.taskpage.what-do-you-need-to")}
              value={form.description}
              onChange={handleChange}
            />

            <label>{t("ui.taskpage.date")}</label>
            <input
              type="date"
              name="date"
              value={form.date}
              onChange={handleChange}
            />

            <label>{t("ui.taskpage.time")}</label>
            <input
              type="time"
              name="time"
              value={form.time}
              onChange={handleChange}
            />

            <label>{t("ui.taskpage.priority")}</label>
            <select
              name="priority"
              value={form.priority}
              onChange={handleChange}
            >
              <option value="low">{t("ui.taskpage.low")}</option>
              <option value="medium">{t("ui.taskpage.medium")}</option>
              <option value="high">{t("ui.taskpage.high")}</option>
            </select>

            <label>{t("ui.taskpage.category")}</label>
            <select
              name="category"
              value={form.category}
              onChange={handleChange}
            >
              <option value="General">{t("ui.taskpage.general")}</option>
              <option value="Health">{t("ui.taskpage.health")}</option>
              <option value="Work">{t("ui.taskpage.work")}</option>
              <option value="Learning">{t("ui.taskpage.learning")}</option>
              <option value="Personal">{t("ui.taskpage.personal")}</option>
              <option value="Finance">{t("ui.taskpage.finance")}</option>
            </select>

            <label>{t("ui.taskpage.recurrence")}</label>
            <select
              name="recurrence"
              value={form.recurrence}
              onChange={handleChange}
            >
              <option value="none">{t("ui.taskpage.none")}</option>
              <option value="daily">{t("ui.taskpage.daily")}</option>
              <option value="weekdays">{t("ui.taskpage.weekdays")}</option>
              <option value="weekly">{t("ui.taskpage.weekly")}</option>
              <option value="monthly">{t("ui.taskpage.monthly")}</option>
            </select>

            <label>{t("ui.taskpage.notes")}</label>
            <textarea
              name="notes"
              placeholder={t("ui.taskpage.optional-notes")}
              value={form.notes}
              onChange={handleChange}
            />

            <button
              type="submit"
              disabled={loading}
            >
              {loading ? "Adding..." : "+ Add Task"}
            </button>

          </form>
        </div>

        {/* TASK LIST */}
        <div className="card">
          <h2>
            Tasks for {form.date}
          </h2>

          {tasks.length === 0 ? (
            <BuddyEmpty scene="task" size={96} title={t("ui.taskpage.nothing-to-do-for-this")}>{t("ui.taskpage.add-a-task-above")}</BuddyEmpty>
          ) : (
            <div className="task-list">

              {tasks.map((task) => (
                <div
                  className={`task-item ${
                    task.completed ? "completed" : ""
                  }`}
                  key={task._id}
                >

                  <div className="task-main">

                    <AnimatedCheck checked={task.completed} onChange={() => toggleTask(task._id)} label={`Mark "${task.title}" ${task.completed ? "not done" : "done"}`} />

                    <div>
                      <h3 className={`fx-strike${task.completed ? " is-done" : ""}`}>{task.title}</h3>

                      {task.description && (
                        <p>{task.description}</p>
                      )}

                      <small>
                        {task.time
                          ? `🕒 ${task.time}`
                          : "No time set"}
                        {" • "}
                        {task.category}
                        {" • "}
                        {task.priority}
                      </small>
                    </div>

                  </div>

                  <button
                    onClick={() =>
                      deleteTask(task._id)
                    }
                  >
                    {t("ui.taskpage.delete")}
                  </button>

                </div>
              ))}

            </div>
          )}
        </div>

      </div>
    </div>
  );
}

export default TaskPage;