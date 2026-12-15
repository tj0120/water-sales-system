<template>
  <div class="login">
    <div class="login__card">
      <div class="login__head">
        <div class="login__logo">💧</div>
        <h2>清泉功能水 · 运营后台</h2>
        <p>请使用管理员 / 运营 / 只读审计账号登录</p>
      </div>

      <div class="form-row">
        <label>手机号</label>
        <input v-model="phone" class="input" placeholder="请输入管理员手机号" @keyup.enter="submit" />
      </div>
      <div class="form-row">
        <label>密码</label>
        <input v-model="password" type="password" class="input" placeholder="请输入密码" @keyup.enter="submit" />
      </div>

      <div v-if="error" class="login__error">{{ error }}</div>

      <button class="btn btn--primary login__btn" :disabled="loading" @click="submit">
        {{ loading ? '登录中…' : '登录' }}
      </button>

      <div class="login__demo">
        演示管理员账号：13800000000 / admin123
      </div>
    </div>
  </div>
</template>

<script>
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { adminApi, setToken } from '../api.js';

export default {
  setup() {
    const router = useRouter();
    const phone = ref('13800000000');
    const password = ref('');
    const loading = ref(false);
    const error = ref('');

    async function submit() {
      error.value = '';
      if (!phone.value || !password.value) {
        error.value = '请填写手机号与密码';
        return;
      }
      loading.value = true;
      try {
        const data = await adminApi.login({ phone: phone.value, password: password.value });
        if (!['admin', 'operator', 'viewer'].includes(data.user.role)) {
          error.value = '该账号不是后台工作人员，无法进入后台';
          return;
        }
        setToken(data.token);
        localStorage.setItem('admin_name', data.user.nickname || '管理员');
        localStorage.setItem('admin_role', data.user.role);
        localStorage.setItem('admin_user_id', String(data.user.id));
        router.push('/');
      } catch (e) {
        error.value = e.message || '登录失败';
      } finally {
        loading.value = false;
      }
    }

    return { phone, password, loading, error, submit };
  },
};
</script>

<style scoped>
.login {
  width: 100%;
  display: flex;
  justify-content: center;
}

.login__card {
  width: 380px;
  padding: 36px 32px 28px;
  background: #fff;
  border-radius: 14px;
  box-shadow: 0 20px 60px rgba(0, 0, 0, 0.28);
}

.login__head {
  text-align: center;
  margin-bottom: 26px;
}

.login__logo {
  font-size: 40px;
}

.login__head h2 {
  margin: 10px 0 6px;
  font-size: 19px;
}

.login__head p {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}

.login__error {
  margin-bottom: 12px;
  padding: 9px 12px;
  border-radius: 6px;
  background: #fef2f2;
  color: #b91c1c;
  font-size: 12.5px;
}

.login__btn {
  width: 100%;
  height: 40px;
  margin-top: 6px;
  font-size: 14px;
}

.login__demo {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px dashed var(--border);
  text-align: center;
  font-size: 12px;
  color: var(--muted);
}
</style>
