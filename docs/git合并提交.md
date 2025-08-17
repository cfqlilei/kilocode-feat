# 克隆你的GitLab项目

git clone http://svn.wesoftcn.com:12080/cfqlilei-git/cfqlilei/kilocode.git
cd <项目目录>

## 添加GitHub原仓库作为远程源，命名为upstream

git remote -v
git remote add upstream https://github.com/Kilo-Org/kilocode.git

git remote set-url origin https://github.com/Kilo-Org/kilocode.git
git remote set-url origin http://svn.wesoftcn.com:12080/cfqlilei-git/cfqlilei/kilocode.git

git remote set-url upstream https://github.com/Kilo-Org/kilocode.git
git remote set-url upstream http://svn.wesoftcn.com:12080/cfqlilei-git/cfqlilei/kilocode.git
git push upstream 陈凤庆/v4.79.0-feat-新增功能:陈凤庆/v4.79.0-feat-新增功能

## 获取upstream的最新代码

git fetch upstream
git fetch origin

## 查看远程分支

git branch -r

## 合并到你的主分支(通常是main或master)

git checkout main
git merge upstream/main

## 推送到GitLab

git push origin main

git push origin 陈凤庆/v4.79.0-feat-新增功能
git push origin 待合并/main-20250815

git push upstream main

git push upstream 陈凤庆/v4.79.0-feat-新增功能
git push upstream 待合并/main-20250815
git push upstream 陈凤庆/v5.81.0

## 合并upstream

git fetch upstream
git checkout main
git rebase upstream/main

## 远程仓库cfqlilei-github

### 添加远程仓库

git remote add cfqlilei-github https://github.com/cfqlilei/kilocode-feat

### 获取远程仓库

git fetch cfqlilei-github

### 提交到远程仓库

git push cfqlilei-github main
git push cfqlilei-github 陈凤庆/v5.81.0:main

git push cfqlilei-github 陈凤庆/v5.81.0
