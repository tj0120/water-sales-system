<template>
  <div>
    <div class="toolbar">
      <input v-model="keyword" class="input" placeholder="搜索商品名称" style="width: 220px" @keyup.enter="reload" />
      <select v-model="status" class="select" @change="reload">
        <option value="">全部状态</option>
        <option value="on">在售</option>
        <option value="off">已下架</option>
      </select>
      <button class="btn" @click="reload">查询</button>
      <div style="flex: 1"></div>
      <button v-if="canWrite" class="btn btn--primary" @click="openCreate">+ 新增商品</button>
    </div>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th style="width: 70px">ID</th>
            <th>商品</th>
            <th style="width: 110px">分类</th>
            <th style="width: 100px">售价</th>
            <th style="width: 90px">库存</th>
            <th style="width: 90px">销量</th>
            <th style="width: 90px">订阅</th>
            <th style="width: 90px">状态</th>
            <th style="width: 230px">操作</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in list" :key="p.id">
            <td>{{ p.id }}</td>
            <td>
              <div class="prod-cell">
                <img :src="p.coverImage || '/static/placeholder.svg'" class="prod-cell__img" alt="" />
                <div>
                  <div class="prod-cell__name">{{ p.name }}</div>
                  <div class="prod-cell__spec">{{ p.spec }}</div>
                </div>
              </div>
            </td>
            <td>{{ p.categoryName }}</td>
            <td class="price">¥{{ yuan(p.price) }}</td>
            <td>
              <span :class="p.stock <= 20 ? 'stock-low' : ''">{{ p.stock }}</span>
            </td>
            <td>{{ p.salesCount }}</td>
            <td>
              <span v-if="p.subscribable" class="tag tag--success">支持</span>
              <span v-else class="tag tag--muted">不支持</span>
            </td>
            <td>
              <span :class="p.status === 'on' ? 'tag tag--success' : 'tag tag--muted'">
                {{ p.status === 'on' ? '在售' : '下架' }}
              </span>
            </td>
            <td>
              <template v-if="canWrite">
                <button class="btn btn--sm" @click="openEdit(p)">编辑</button>
                <button class="btn btn--sm" style="margin-left: 6px" @click="openStock(p)">调库存</button>
                <button class="btn btn--sm btn--danger" style="margin-left: 6px" @click="toggleShelf(p)">
                  {{ p.status === 'on' ? '下架' : '上架' }}
                </button>
              </template>
              <span v-else class="readonly">只读</span>
            </td>
          </tr>
          <tr v-if="!list.length">
            <td colspan="9" class="empty">暂无商品</td>
          </tr>
        </tbody>
      </table>

      <div class="pager">
        <span>共 {{ total }} 条</span>
        <button class="btn btn--sm" :disabled="page <= 1" @click="goPage(page - 1)">上一页</button>
        <span>{{ page }} / {{ totalPages }}</span>
        <button class="btn btn--sm" :disabled="page >= totalPages" @click="goPage(page + 1)">下一页</button>
      </div>
    </div>

    <!-- 新增/编辑弹窗 -->
    <div v-if="editing" class="modal-mask" @click.self="editing = null">
      <div class="modal">
        <h3>{{ editing.id ? '编辑商品' : '新增商品' }}</h3>

        <div class="form-row">
          <label>商品名称 *</label>
          <input v-model="form.name" class="input" placeholder="如：电解质运动水 550ml×24瓶" />
        </div>
        <div class="form-row">
          <label>副标题</label>
          <input v-model="form.subtitle" class="input" placeholder="一句话卖点" />
        </div>
        <div class="form-grid">
          <div class="form-row">
            <label>分类 *</label>
            <select v-model.number="form.categoryId" class="select">
              <option v-for="c in categories" :key="c.id" :value="c.id">{{ c.name }}</option>
            </select>
          </div>
          <div class="form-row">
            <label>规格</label>
            <input v-model="form.spec" class="input" placeholder="550ml×24瓶/箱" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-row">
            <label>售价（元）*</label>
            <input v-model.number="priceYuan" class="input" type="number" step="0.01" />
          </div>
          <div class="form-row">
            <label>划线价（元）</label>
            <input v-model.number="originYuan" class="input" type="number" step="0.01" />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-row">
            <label>库存</label>
            <input
              v-model.number="form.stock"
              class="input"
              type="number"
              :disabled="!!editing.id"
              :title="editing.id ? '编辑时不能改库存，请关闭后使用“调库存”' : ''"
            />
          </div>
          <div class="form-row">
            <label>排序（越小越靠前）</label>
            <input v-model.number="form.sortOrder" class="input" type="number" />
          </div>
        </div>
        <div class="form-row">
          <label>功能标签（逗号分隔）</label>
          <input v-model="tagsText" class="input" placeholder="0糖0卡, 电解质, 运动补水" />
        </div>
        <div class="form-row">
          <label>封面图路径</label>
          <input v-model="form.coverImage" class="input" placeholder="/static/product-electrolyte.svg" />
          <div class="upload-row">
            <input
              class="file-input"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              :disabled="uploading"
              @change="onPickImage"
            />
            <span class="upload-tip">{{ uploading ? '图片上传中…' : '或选择本地图片上传（PNG/JPEG/WebP/GIF，≤2MB）' }}</span>
          </div>
        </div>
        <div class="form-row">
          <label>商品说明</label>
          <textarea v-model="form.description" class="input" style="height: 80px; padding: 8px 10px"></textarea>
        </div>
        <div class="form-row">
          <label>
            <input v-model="form.subscribable" type="checkbox" />
            支持定期订阅配送
          </label>
        </div>
        <div class="form-row">
          <label>状态</label>
          <select v-model="form.status" class="select">
            <option value="on">在售</option>
            <option value="off">下架</option>
          </select>
        </div>

        <div class="modal-actions">
          <button class="btn" @click="editing = null">取消</button>
          <button class="btn btn--primary" :disabled="saving" @click="save">{{ saving ? '保存中…' : '保存' }}</button>
        </div>
      </div>
    </div>

    <!-- 调库存弹窗 -->
    <div v-if="stockTarget" class="modal-mask" @click.self="stockTarget = null">
      <div class="modal" style="max-width: 380px">
        <h3>调整库存</h3>
        <p style="margin: 0 0 16px; color: var(--muted); font-size: 13px">
          {{ stockTarget.name }} · 当前库存 {{ stockTarget.stock }}
        </p>
        <div class="form-row">
          <label>调整数量（正数入库，负数出库）</label>
          <input v-model.number="stockDelta" class="input" type="number" placeholder="如 100 或 -20" />
        </div>
        <div class="modal-actions">
          <button class="btn" @click="stockTarget = null">取消</button>
          <button class="btn btn--primary" @click="applyStock">确认调整</button>
        </div>
      </div>
    </div>
  </div>
</template>

<script>
import { ref, reactive, computed, onMounted } from 'vue';
import { adminApi, yuan } from '../api.js';
import { showToast, showError } from '../toast.js';
import { hasPermission } from '../permissions.js';

export default {
  setup() {
    const list = ref([]);
    const categories = ref([]);
    const total = ref(0);
    const page = ref(1);
    const pageSize = 10;
    const keyword = ref('');
    const status = ref('');
    const canWrite = computed(() => hasPermission('products:write'));

    const editing = ref(null);
    const saving = ref(false);
    const form = reactive({
      name: '',
      subtitle: '',
      categoryId: null,
      spec: '',
      stock: 0,
      sortOrder: 99,
      coverImage: '',
      description: '',
      subscribable: false,
      status: 'on',
    });
    const priceYuan = ref(0);
    const originYuan = ref(0);
    const tagsText = ref('');

    const stockTarget = ref(null);
    const stockDelta = ref(null);
    const uploading = ref(false);

    const totalPages = computed(() => Math.max(1, Math.ceil(total.value / pageSize)));

    async function load() {
      try {
        const data = await adminApi.products({
          page: page.value,
          pageSize,
          keyword: keyword.value,
          status: status.value,
        });
        list.value = data.list;
        total.value = data.total;
      } catch (e) {
        showError(e);
      }
    }

    async function loadCategories() {
      try {
        categories.value = await adminApi.categories();
      } catch (e) {
        showError(e);
      }
    }

    function reload() {
      page.value = 1;
      load();
    }

    function goPage(p) {
      page.value = p;
      load();
    }

    function resetForm() {
      Object.assign(form, {
        name: '',
        subtitle: '',
        categoryId: categories.value[0]?.id || null,
        spec: '',
        stock: 0,
        sortOrder: 99,
        coverImage: '/static/product-electrolyte.svg',
        description: '',
        subscribable: false,
        status: 'on',
      });
      priceYuan.value = 0;
      originYuan.value = 0;
      tagsText.value = '';
    }

    function openCreate() {
      resetForm();
      editing.value = { id: 0 };
    }

    function openEdit(p) {
      Object.assign(form, {
        name: p.name,
        subtitle: p.subtitle,
        categoryId: p.categoryId,
        spec: p.spec,
        stock: p.stock,
        sortOrder: p.sortOrder,
        coverImage: p.coverImage,
        description: p.description,
        subscribable: p.subscribable,
        status: p.status,
      });
      priceYuan.value = p.price / 100;
      originYuan.value = p.originPrice / 100;
      tagsText.value = (p.tags || []).join(', ');
      editing.value = p;
    }

    async function save() {
      if (!form.name.trim()) {
        showToast('请填写商品名称', true);
        return;
      }
      saving.value = true;
      const payload = {
        ...form,
        price: Math.round(Number(priceYuan.value) * 100),
        originPrice: Math.round(Number(originYuan.value) * 100),
        tags: tagsText.value
          .split(/[,，]/)
          .map((s) => s.trim())
          .filter(Boolean),
        images: [form.coverImage],
      };
      if (editing.value.id) delete payload.stock;
      try {
        if (editing.value.id) {
          await adminApi.updateProduct(editing.value.id, payload);
          showToast('已保存');
        } else {
          await adminApi.createProduct(payload);
          showToast('已创建');
        }
        editing.value = null;
        load();
      } catch (e) {
        showError(e);
      } finally {
        saving.value = false;
      }
    }

    function openStock(p) {
      stockTarget.value = p;
      stockDelta.value = null;
    }

    async function applyStock() {
      const delta = Number(stockDelta.value);
      if (!Number.isInteger(delta) || delta === 0) {
        showToast('请输入非零整数', true);
        return;
      }
      try {
        await adminApi.adjustStock(stockTarget.value.id, delta);
        showToast('库存已更新');
        stockTarget.value = null;
        load();
      } catch (e) {
        showError(e);
      }
    }

    async function toggleShelf(p) {
      const next = p.status === 'on' ? 'off' : 'on';
      try {
        await adminApi.updateProduct(p.id, { status: next });
        showToast(next === 'on' ? '已上架' : '已下架');
        load();
      } catch (e) {
        showError(e);
      }
    }

    function readAsDataUrl(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('读取图片失败'));
        reader.readAsDataURL(file);
      });
    }

    async function onPickImage(event) {
      const file = event.target.files?.[0];
      if (!file) return;
      if (file.size > 2 * 1024 * 1024) {
        showToast('图片不能超过 2MB', true);
        event.target.value = '';
        return;
      }
      uploading.value = true;
      try {
        const dataUrl = await readAsDataUrl(file);
        const result = await adminApi.uploadImage(dataUrl);
        form.coverImage = result.url;
        showToast('图片已上传');
      } catch (e) {
        showError(e);
      } finally {
        uploading.value = false;
        event.target.value = '';
      }
    }

    onMounted(() => {
      loadCategories();
      load();
    });

    return {
      list,
      categories,
      total,
      page,
      keyword,
      status,
      editing,
      saving,
      form,
      priceYuan,
      originYuan,
      tagsText,
      stockTarget,
      stockDelta,
      uploading,
      canWrite,
      onPickImage,
      totalPages,
      load,
      reload,
      goPage,
      openCreate,
      openEdit,
      save,
      openStock,
      applyStock,
      toggleShelf,
      yuan,
    };
  },
};
</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
}

.prod-cell {
  display: flex;
  align-items: center;
  gap: 10px;
}

.prod-cell__img {
  width: 42px;
  height: 42px;
  border-radius: 6px;
  object-fit: cover;
  background: #f1f5f9;
}

.prod-cell__name {
  font-weight: 600;
  font-size: 13px;
}

.prod-cell__spec {
  margin-top: 2px;
  font-size: 11.5px;
  color: var(--muted);
}

.price {
  color: #ef4444;
  font-weight: 700;
}

.stock-low {
  color: #ef4444;
  font-weight: 700;
}

.upload-row {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 8px;
}

.file-input {
  max-width: 190px;
  font-size: 12px;
}

.upload-tip {
  font-size: 12px;
  color: var(--muted);
}

.readonly {
  color: var(--muted);
  font-size: 12px;
}
</style>
